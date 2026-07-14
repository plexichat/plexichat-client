import { defineConfig } from "vite";
import { resolve, sep } from "path";
import { readdirSync, statSync, readFileSync, writeFileSync } from "fs";
import crypto from "crypto";

// Cache-bust the runtime client config (config.js) so browsers actually pick
// up a new config.js after a deploy. Without this the URL (config.js?v=...) is
// baked into the build and never changes, so a corrected config.js is ignored.
const pkgVersion = JSON.parse(
  readFileSync(resolve(__dirname, "package.json"), "utf8"),
).version;

function configCacheBust() {
  return {
    name: "plexichat-config-cache-bust",
    transformIndexHtml(html) {
      return html.replace(
        /config\.js\?v=[^"'>]+/g,
        `config.js?v=${pkgVersion}-cfg1`,
      );
    },
  };
}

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
        // Strip any pre-existing version param, then apply the content hash.
        const clean = url.split("#")[0].split("?")[0];
        const key = clean.startsWith("/") ? clean : "/" + clean;
        // Remove an existing trailing ?v=... / &v=... so we don't double up.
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

export default defineConfig({
  // Source root — Vite serves and processes files from here
  root: "src",

  // Build output
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    sourcemap: true,
    manifest: true,
    rollupOptions: {
      input: {
        // HTML entry points — Vite processes these and injects hashed asset URLs
        index: resolve(__dirname, "src/index.html"),
        app: resolve(__dirname, "src/app.html"),
        register: resolve(__dirname, "src/register.html"),
        settings: resolve(__dirname, "src/settings.html"),
        "forgot-password": resolve(__dirname, "src/forgot-password.html"),
        "reset-password": resolve(__dirname, "src/reset-password.html"),
        error: resolve(__dirname, "src/error.html"),
        "oauth-callback": resolve(__dirname, "src/oauth-callback.html"),
      },
    },
  },

  // Development server
  server: {
    port: 5173,
    strictPort: false,
    // In dev, proxy API-direct calls if testing against a local API server.
    // The server address is configured in localStorage.plexichat_server_address
    // or via window.PLEXICHAT_DEFAULT_SERVER at build time.
  },

  // Public directory — copied verbatim to dist root (favicon, robots.txt, etc.)
  publicDir: "../public",

  // Resolve aliases
  resolve: {
    alias: {
      "@": resolve(__dirname, "src"),
    },
  },

  plugins: [fullCacheBust()],
});
