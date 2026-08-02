import { defineConfig } from "vite";
import { resolve, sep } from "path";
import { readdirSync, statSync, readFileSync, writeFileSync } from "fs";
import crypto from "crypto";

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
  return source.replace(configPattern, `data-initial-route="${routeJson}"`);
}

function protectedRoutePlugin() {
  return {
    name: "plexichat-protected-route-entry",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const requestPath = (req.url || "").split("?")[0];
        const isAppRoute =
          requestPath === "/app" ||
          requestPath.startsWith("/app/servers/") ||
          requestPath.startsWith("/app/dms/") ||
          requestPath.startsWith("/app/friends");
        const isSettingsRoute =
          requestPath === "/settings" || requestPath.startsWith("/settings/");
        const entryFile = isAppRoute
          ? "src/app.html"
          : isSettingsRoute
            ? "src/settings.html"
            : null;

        if (!entryFile) {
          next();
          return;
        }

        try {
          let source = readFileSync(resolve(__dirname, entryFile), "utf8");
          if (entryFile === "src/app.html") {
            source = injectInitialRoute(source, getInitialRoute(requestPath));
          }
          const html = await server.transformIndexHtml(
            req.url || requestPath,
            source,
          );
          res.statusCode = 200;
          res.setHeader("Content-Type", "text/html");
          res.end(html);
        } catch (error) {
          next(error);
        }
      });
    },
  };
}

export default defineConfig({
  root: "src",
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    sourcemap: true,
    manifest: true,
    rollupOptions: {
      input: {
        index: resolve(__dirname, "src/index.html"),
        app: resolve(__dirname, "src/app.html"),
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
    },
  },
  publicDir: "../public",
  resolve: {
    alias: {
      "@": resolve(__dirname, "src"),
    },
  },
  plugins: [protectedRoutePlugin(), fullCacheBust()],
});
