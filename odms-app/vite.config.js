import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const backendUrl = env.VITE_API_URL || 'http://localhost:5002';

  return {
    plugins: [react()],
    server: {
      port: 5173,
      proxy: {
        '/api': {
          target: backendUrl,
          changeOrigin: true,
        },
        '/uploads': {
          target: backendUrl,
          changeOrigin: true,
        },
        '/socket.io': {
          target: backendUrl,
          ws: true,
        },
      },
    },
    resolve: {
      alias: {
        '@': '/src',
      },
    },
    build: {
      // No sourcemaps in production — saves significant build memory & time.
      sourcemap: false,
      // esbuild minify is fast and far lighter on memory than terser.
      minify: 'esbuild',
      // Skip the "computing gzip size" pass. It re-compresses every output chunk
      // in memory purely to print sizes in the build log — on a RAM-limited
      // deploy server that spike is what gets OOM-killed (the build dies right
      // after "rendering chunks..."). Disabling it cuts peak memory and time.
      reportCompressedSize: false,
      chunkSizeWarningLimit: 2800,
      rollupOptions: {
        output: {
          // Split node_modules into SEVERAL smaller vendor chunks so the
          // minify/render step works on smaller pieces — lower peak memory on a
          // RAM-limited deploy box (the build was OOM-killed while rendering one
          // ~2.6MB vendor chunk). The split is chosen to avoid circular chunks
          // (which cause "cannot access before initialization" at runtime):
          //   - heavy on-demand libs → undefined, so they STAY lazy async chunks.
          //   - react core → a pure leaf (no external deps) → can't form a cycle.
          //   - antd + @ant-design/* (incl. icons) + rc-* + dayjs → one tightly
          //     co-dependent cluster, kept TOGETHER. (Splitting icons out fails:
          //     @ant-design/icons imports rc-util, so it forms an icons↔antd cycle.)
          //   - everything else → `vendor`.
          // Result: two ~1.3MB chunks instead of one ~2.6MB one → roughly half the
          // peak memory in the render/minify step that was being OOM-killed.
          manualChunks(id) {
            const norm = id.replace(/\\/g, '/');
            if (!norm.includes('/node_modules/')) return undefined; // app code stays together
            const pkg = norm.split('/node_modules/').pop();
            if (/^(xlsx|mammoth|pdfjs-dist|jspdf|html2canvas|file-saver)(\/|$)/.test(pkg)) return undefined;
            if (/^(react|react-dom|scheduler)(\/|$)/.test(pkg)) return 'react-vendor';
            if (/^(antd|@ant-design|@ctrl\/tinycolor|rc-[a-z-]+|@rc-component|dayjs)(\/|$)/.test(pkg)) return 'antd-vendor';
            return 'vendor';
          },
        },
      },
    },
  };
});
