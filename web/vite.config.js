import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { nodePolyfills } from 'vite-plugin-node-polyfills';

// GramJS (the `telegram` package) was written for Node first and leans on a
// handful of Node built-ins (Buffer, process, global) even though its actual
// network transport is isomorphic and works fine over WebSockets in a
// browser tab. vite-plugin-node-polyfills shims just those globals so the
// library loads and runs unmodified in the browser bundle.
export default defineConfig({
  plugins: [
    nodePolyfills({
      globals: {
        Buffer: true,
        global: true,
        process: true,
      },
    }),
  ],
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        signup: resolve(__dirname, 'signup.html'),
        login: resolve(__dirname, 'login.html'),
        dashboard: resolve(__dirname, 'dashboard.html'),
      },
    },
  },
  server: {
    port: 5173,
  },
});
