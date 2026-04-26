import { defineConfig } from 'vite';
import { resolve } from 'path';

export default defineConfig({
  // Source directory
  root: 'src',
  
  // Build output directory
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    sourcemap: true,
    manifest: true,
    rollupOptions: {
      input: {
        'main-js': resolve(__dirname, 'src/js/entry-main.js'),
        'app': resolve(__dirname, 'src/js/app.js'),
        'login': resolve(__dirname, 'src/js/entry-login.js'),
        'register': resolve(__dirname, 'src/js/entry-register.js'),
        'settings': resolve(__dirname, 'src/js/entry-settings.js'),
        'main-css': resolve(__dirname, 'src/css/entry-main.css'),
      },
      output: {
        entryFileNames: 'assets/[name]-[hash].js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash].[ext]',
      },
    },
  },
  
  // Development server
  server: {
    port: 5173,
    strictPort: false,
    proxy: {
      // Proxy API requests to Flask during development
      '/session': 'http://localhost:5000',
      '/oauth': 'http://localhost:5000',
    },
  },
  
  // Public directory (copied to dist)
  publicDir: '../public',
  
  // Resolve aliases
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
    },
  },
});
