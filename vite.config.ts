import { defineConfig } from "vite";

// Azure Static Web Apps やサブディレクトリ公開でも動くよう相対パス出力
export default defineConfig({
  base: "./",
  build: {
    outDir: "dist",
    assetsDir: "assets",
  },
});
