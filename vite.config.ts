import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Only for the dev harness (npm run dev). The extension itself is built by scripts/build.mjs.
export default defineConfig({
  root: "harness",
  plugins: [react()],
  server: { port: 5188, strictPort: true, fs: { allow: [".."] } },
});
