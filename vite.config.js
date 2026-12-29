import { defineConfig } from "vite";
import { resolve, sep } from "path";
import { readdirSync, statSync, readFileSync, writeFileSync } from "fs";
import crypto from "crypto";
import { execFileSync } from "child_process";

// Content-hash EVERY emitted file and append ?v=<hash> to all local references
// in the HTML. This makes caching safe: the HTML/config are served no-cache by
// nginx (entry points), while every other asset gets an immutable, versioned
// URL that changes whenever the file changes — so deploys always bust cache.
function hashFile(p) {
  return crypto
    .createHash("sha256")
    .update(readFileSync(p))
    .digest("hex")
    .slice(0, 12);
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === "assets") continue; // already content-hashed by Vite
    const full = resolve(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

function fullCacheBust() {
  return {
    name: "plexichat-full-cache-bust",
    apply: "build",
    closeBundle() {
      const dist = resolve(__dirname, "dist");
      if (!statSync(dist, { throwIfNoExist: false })) return;
      const files = walk(dist);
      const hashes = {};
      for (const f of files) {
        const rel = "/" + f.slice(dist.length + 1).split(sep).join("/");
        hashes[rel] = hashFile(f);
      }
      const transform = (url) => {
        if (/^(https?:)?\/\//.test(url) || url.startsWith("data:")) return null;
        const clean = url.split("#")[0].split("?")[0];
        const key = clean.startsWith("/") ? clean : "/" + clean;
        const stripped = url.replace(/[?&]v=[^&]+/, "");
        return hashes[key]
          ? `${stripped}${stripped.includes("?") ? "&" : "?"}v=${hashes[key]}`
          : null;
      };
      const attrRe = /((?:src|href|content)\s*=\s*")([^"]+)(")/gi;
      for (const f of files) {
        if (!f.endsWith(".html") && !f.endsWith(".htm")) continue;
        let html = readFileSync(f, "utf8");
        html = html.replace(attrRe, (m, pre, url, post) => {
          const t = transform(url);
          return t ? pre + t + post : m;
        });
        writeFileSync(f, html);
      }
    },
  };
}

function safeDecodeComponent(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function getInitialRoute(requestPath) {
  const route = { path: requestPath };
  const parts = requestPath.split("/");
  if (
    parts[1] === "app" &&
    parts[2] === "servers" &&
    parts[3] &&
    parts[4] === "channels" &&
    parts[5]
  ) {
    route.server_id = safeDecodeComponent(parts[3]);
    route.channel_id = safeDecodeComponent(parts[5]);
  } else if (parts[1] === "app" && parts[2] === "dms" && parts[3]) {
    route.channel_id = safeDecodeComponent(parts[3]);
  }
  return route;
}

function injectInitialRoute(source, route) {
  const routeJson = JSON.stringify(route)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
  const configPattern = /data-initial-route="[^"]*"/;
  if (!configPattern.test(source)) {
    throw new Error("app.html is missing data-initial-route");
  }
  // Use a replacer FUNCTION, never a string. String.prototype.replace gives
  // `$&`, `$'`, `` $` ``, `$1` and friends special meaning in a string
  // replacement: route values come from the request path, so a URL such as
  // /app/servers/$&/channels/x would otherwise splice the matched attribute
  // (with its literal quotes) into the output and corrupt the markup. A
  // function replacer returns the value verbatim, so URL text can never be
  // interpreted as a substitution pattern.
  return source.replace(configPattern, () => `data-initial-route="${routeJson}"`);
}

// Map protected routes (``/app``, ``/settings`` and their sub-routes) to
// their HTML entry file. Shared by the dev and preview middleware so the two
// can never drift. ``built`` selects ``dist/`` (preview) vs ``src/`` (dev);
// ``transform`` (dev only) rewrites module URLs via ``transformIndexHtml``.
function protectedRouteMiddleware(built, transform) {
  return async (req, res, nextInner) => {
    const requestPath = (req.url || "").split("?")[0];
    const isAppRoute = requestPath === "/app" || requestPath.startsWith("/app/");
    const isSettingsRoute =
      requestPath === "/settings" || requestPath.startsWith("/settings/");
    const isSuiteRoute = requestPath === "/suite" || requestPath.startsWith("/suite/");
    if (!isAppRoute && !isSettingsRoute && !isSuiteRoute) {
      nextInner();
      return;
    }
    const entryFile = isAppRoute
      ? "app.html"
      : isSuiteRoute
        ? "suite.html"
        : "settings.html";
    const htmlPath = resolve(
      __dirname,
      built ? "dist" : "src",
      entryFile,
    );
    if (!statSync(htmlPath, { throwIfNoExist: false })) {
      nextInner();
      return;
    }
    try {
      let source = readFileSync(htmlPath, "utf8");
      if (isAppRoute) {
        source = injectInitialRoute(source, getInitialRoute(requestPath));
      }
      const html = transform ? await transform(req.url || requestPath, source) : source;
      res.statusCode = 200;
      res.setHeader("Content-Type", "text/html");
      res.end(html);
    } catch (error) {
      nextInner(error);
    }
  };
}

function protectedRoutePlugin() {
  return {
    name: "plexichat-protected-route-entry",
    configureServer(server) {
      server.middlewares.use(protectedRouteMiddleware(false, (url, source) =>
        server.transformIndexHtml(url, source),
      ));
    },
    // The production build replaces module URLs with content-hashed asset
    // paths, so ``transformIndexHtml`` is a no-op here; the middleware only
    // needs to map the protected routes to their built HTML entry files.
    configurePreviewServer(server) {
      server.middlewares.use(protectedRouteMiddleware(true, null));
    },
  };
}

// Stamp the copied ``dist/config.js`` with the version in ``package.json``.
//
// ``public/config.js`` is copied verbatim, so the artifact otherwise ships
// whatever literal the template was last edited to -- a release that bumps
// ``package.json`` and misses it publishes a bundle reporting an older build
// (1.0.0a131 shipped "1.0.0a124"). Runs before ``fullCacheBust``, which hashes
// this file into the entry pages' ``?v=`` query, and before ``precompress``,
// which deliberately writes no twin for it.
function configVersionPlugin() {
  return {
    name: "plexichat-config-version",
    apply: "build",
    closeBundle() {
      const dist = resolve(__dirname, "dist");
      if (!statSync(dist, { throwIfNoExist: false })) return;
      const version = JSON.parse(readFileSync(resolve(__dirname, "package.json"), "utf8")).version;
      execFileSync(
        process.execPath,
        [resolve(__dirname, "scripts", "stamp-config-version.cjs"), dist, "--version", version],
        { stdio: "inherit" },
      );
    },
  };
}

// Write a ``.gz`` next to every compressible file in the bundle.
//
// The client image is served by nginx with ``gzip_static on``, which answers
// with the pre-built file instead of compressing per request -- the assets are
// content-hashed and immutable, so the work is paid once at build time. Runs
// after ``fullCacheBust`` so the ``.gz`` files are not folded into any hashed
// URL, and before the chunk budget check, which only looks at JS chunks.
//
// The script runs as a child process rather than being imported: it is a
// CommonJS CLI with its own tests (tests/unit/precompress.test.mjs), and
// esbuild rewrites this config to ESM, where a bundled CJS ``require`` of
// ``node:fs`` breaks. Running the real entrypoint also means a failure here
// fails the build instead of silently shipping an uncompressed bundle.
function precompressPlugin() {
  return {
    name: "plexichat-precompress",
    apply: "build",
    closeBundle() {
      const dist = resolve(__dirname, "dist");
      if (!statSync(dist, { throwIfNoExist: false })) return;
      execFileSync(
        process.execPath,
        [resolve(__dirname, "scripts", "precompress.cjs"), dist],
        { stdio: "inherit" },
      );
    },
  };
}

// Fail the build if any always-loaded (non-lazy) chunk exceeds the
// 500 kB budget. The lazy `univer` chunk is exempt: it is fetched only on
// first workbook open (or warmed idly) and covered by chunkSizeWarningLimit
// below. This keeps Vite's size signal for the shell without warning about
// the known-lazy spreadsheet engine on every build.
function chunkBudgetPlugin() {
  return {
    name: "plexichat-chunk-budget",
    apply: "build",
    generateBundle(_options, bundle) {
      const over = [];
      for (const [name, item] of Object.entries(bundle)) {
        if (item.type !== "chunk" || !item.code) continue;
        if (item.facadeModuleId) continue; // entry: measured via its splits
        // Chunk names are the manualChunks keys ("univer", "chat-...").
        if (item.name === "univer") continue; // lazy spreadsheet engine
        const size = Buffer.byteLength(item.code, "utf8");
        if (size > 500 * 1024) over.push(`${name} ${(size / 1024).toFixed(0)} kB`);
      }
      if (over.length > 0) {
        throw new Error(
          `Chunk budget exceeded (500 kB, non-lazy chunks): ${over.join(", ")}. ` +
          `Split the oversized chunk via manualChunks instead of raising the budget.`,
        );
      }
    },
  };
}

export default defineConfig({
  root: "src",
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    // Rollup keeps every transformed module plus every generated .map in
    // memory until ``rendering chunks`` finishes, and the lazy ``univer``
    // chunk alone emits a ~28 MB map. That peaks above V8's ~2.2 GB default
    // old-space ceiling, so the build aborts with "Ineffective mark-compacts
    // near heap limit" on an otherwise healthy machine. ``npm run build``
    // therefore launches Vite with a raised heap limit; keep them in sync if
    // either side changes.
    sourcemap: true,
    manifest: true,
    // Covers the lazy `univer` spreadsheet chunk (~10 MB, fetched only on
    // first workbook open). The chunkBudgetPlugin above still enforces
    // 500 kB for every always-loaded chunk, so shell growth keeps failing
    // loudly instead of hiding behind this limit.
    chunkSizeWarningLimit: 11000,
    rollupOptions: {
      input: {
        index: resolve(__dirname, "src/index.html"),
        app: resolve(__dirname, "src/app.html"),
        suite: resolve(__dirname, "src/suite.html"),
        register: resolve(__dirname, "src/register.html"),
        settings: resolve(__dirname, "src/settings.html"),
        "forgot-password": resolve(__dirname, "src/forgot-password.html"),
        "reset-password": resolve(__dirname, "src/reset-password.html"),
        error: resolve(__dirname, "src/error.html"),
        "oauth-callback": resolve(__dirname, "src/oauth-callback.html"),
      },
      output: {
        manualChunks(id) {
          // Rollup normalizes IDs differently across operating systems.
          const normalizedId = id.replace(/\\\\/g, "/");

          // CodeMirror and its Lezer parsers are shared by the artifact and
          // PlexiScript editors. Keep them out of the always-loaded chat shell
          // so the editor dependency graph is cached independently.
          const packageMatch = normalizedId.match(
            /\/node_modules\/(@[^/]+\/[^/]+|[^/]+)/,
          );
          if (packageMatch) {
            const packageName = packageMatch[1];
            if (
              packageName.startsWith("@codemirror/") ||
              packageName.startsWith("@lezer/")
            ) {
              return `editor-${packageName.replace("/", "-")}`;
            }
            // Univer is loaded lazily by the PlexiSum renderer adapter and
            // is never part of the always-loaded chat shell. Keep the whole
            // @univerjs/* graph in one independently-cached chunk: the
            // packages cross-import each other (splitting produces circular
            // chunks) and the CSS/locale side effects require the single-
            // chunk execution order the renderer relies on.
            if (packageName.startsWith("@univerjs/")) {
              return "univer";
            }
          }

          // The API facade is imported by EVERY HTML entry (login, register,
          // OAuth callback, settings, app, suite). Rollup pulls the unassigned
          // dependencies of a manual chunk into that same chunk, and the Suite
          // launcher imports the shared API layer (api/{core,state,facade,
          // suite,sum,stash,...}). Without an explicit assignment those API
          // primitives are therefore absorbed into the lazy `launcher-core`
          // chunk, and every auth page statically imports launcher-core --
          // dragging the whole Suite graph (sheets/workspace/formulas,
          // >1 MB) onto its critical path. Pin the API layer to its own small,
          // independently-cacheable chunk so Suite code never rides along.
          if (/\/src\/js\/api\//.test(normalizedId)) {
            return "api-core";
          }

          // These are the largest always-loaded local feature groups. Splitting
          // them gives the browser independently cacheable chunks and keeps the
          // entry chunk below Vite's warning threshold without hiding size data.
          if (normalizedId.endsWith("/src/js/servers.js")) return "chat-servers";
          if (normalizedId.endsWith("/src/js/voice.js")) return "chat-voice";
          if (
            normalizedId.includes("/src/js/modules/messages/") ||
            normalizedId.endsWith("/src/js/messages.js")
          ) {
            return "chat-messages";
          }
          if (
            normalizedId.endsWith("/src/js/plexiscript.js") ||
            normalizedId.endsWith("/src/js/plexiscribe.js") ||
            normalizedId.endsWith("/src/js/whiteboard.js")
          ) {
            return "artifact-adapters";
          }

          // A handful of tiny, pure helpers under suite/shared/ and one
          // manifest-data module are imported *synchronously* by the chat
          // shell: app/init.js parses the deep-link hash, artifacts.js and
          // message-ui.js use the debounce/search helpers, and message-ui.js
          // uses the roving-focus helper. If they are left to fall through to
          // the general launcher-core bucket below, Rollup turns the entire
          // Suite launcher graph (core + sheets + workspace + formulas) into
          // a static import of every chat page -- the lazy launcher keeps
          // riding the chat critical path even though no Suite view is open.
          // Pin just these leaf helpers to a small chunk so the launcher stays
          // lazy on the chat path while the standalone Suite page still gets
          // the same modules (now from this shared chunk).
          if (
            normalizedId.includes('/src/js/suite/shared/navigation.js') ||
            normalizedId.includes('/src/js/suite/shared/search.js') ||
            normalizedId.includes('/src/js/suite/shared/roving-tabindex.js') ||
            normalizedId.includes('/src/js/suite/shared/download-filename.js') ||
            normalizedId.includes('/src/js/suite/shared/plexisum-local-data.js') ||
            normalizedId.includes('/src/js/suite/registry/app-manifests.js')
          ) {
            return 'suite-utils';
          }

          // ui/tooltip.js is imported synchronously by both the chat shell and
          // the settings page, but the artifact editors also use it. Left
          // unassigned it is absorbed into the lazy `artifact-adapters` chunk,
          // so settings.html ends up preloading the entire artifact editor,
          // PlexiSuite launcher and CodeMirror graph for a page that never
          // opens any of them. Pin it to its own tiny chunk so that graph
          // stays lazy.
          if (normalizedId.endsWith('/src/js/ui/tooltip.js')) {
            return 'ui-shared';
          }

          // The Suite launcher is statically imported by both the app and
          // suite entries (and its refresh hook is reached from the Stash
          // uploader). As one chunk its local graph outgrew the 500 kB
          // non-lazy budget. Split it into logical, independently cacheable
          // pieces so each stays under the budget -- keep the budget intact.
          // The formula engine and the spreadsheet workspace are the two
          // largest subgraphs; isolate them before the general launcher core.
          if (normalizedId.includes("/src/js/suite/apps/plexisum/formula-engine/")) {
            return "launcher-formulas";
          }
          if (normalizedId.includes("/src/js/suite/apps/plexisum/workspace/")) {
            return "launcher-workspace";
          }
          if (normalizedId.includes("/src/js/suite/apps/plexisum/")) {
            return "launcher-sheets";
          }
          if (
            normalizedId.endsWith("/src/js/suite/launcher.js") ||
            normalizedId.includes("/src/js/suite/launcher/") ||
            normalizedId.includes("/src/js/suite/apps/plexistash/") ||
            normalizedId.includes("/src/js/suite/shared/") ||
            normalizedId.includes("/src/js/suite/registry/") ||
            normalizedId.includes("/src/js/suite/home/")
          ) {
            return "launcher-core";
          }
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": {
        target: process.env.PLAYWRIGHT_BACKEND_URL || "http://127.0.0.1:5411",
        changeOrigin: true,
      },
      "/health": {
        target: process.env.PLAYWRIGHT_BACKEND_URL || "http://127.0.0.1:5411",
        changeOrigin: true,
      },
      "/gateway": {
        target: process.env.PLAYWRIGHT_BACKEND_URL || "http://127.0.0.1:5411",
        changeOrigin: true,
        ws: true,
      },
    },
  },
  // `vite preview` (the default e2e web server) does NOT inherit the
  // `server.proxy` block above — it has its own `preview.proxy` config.
  // Without this mirror, app-origin `/api` calls against a preview build
  // would hit the static file handler instead of the backend.
  preview: {
    port: 4173,
    proxy: {
      "/api": {
        target: process.env.PLAYWRIGHT_BACKEND_URL || "http://127.0.0.1:5411",
        changeOrigin: true,
      },
      "/health": {
        target: process.env.PLAYWRIGHT_BACKEND_URL || "http://127.0.0.1:5411",
        changeOrigin: true,
      },
      "/gateway": {
        target: process.env.PLAYWRIGHT_BACKEND_URL || "http://127.0.0.1:5411",
        changeOrigin: true,
        ws: true,
      },
    },
  },
  publicDir: "../public",
  resolve: {
    alias: {
      "@": resolve(__dirname, "src"),
    },
  },
  plugins: [
    protectedRoutePlugin(),
    configVersionPlugin(),
    fullCacheBust(),
    precompressPlugin(),
    chunkBudgetPlugin(),
  ],
});
