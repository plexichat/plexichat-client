import { defineConfig } from "vite";
import { resolve } from "path";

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
});
