import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

/**
 * Wails serves the frontend from its own scheme (wails://). Vite tags the
 * built <script> and <link> with `crossorigin`, which makes WebView2 run a
 * CORS check against that scheme and drop both files — the window then opens
 * grey and empty, with no error anywhere. Strip the attribute.
 */
function stripCrossorigin(): Plugin {
  return {
    name: "termify:strip-crossorigin",
    enforce: "post",
    transformIndexHtml(html) {
      return html.replace(/\s+crossorigin(="[^"]*")?/g, "");
    },
  };
}

export default defineConfig({
  plugins: [react(), stripCrossorigin()],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "chrome108",
    chunkSizeWarningLimit: 2000,
  },
});
