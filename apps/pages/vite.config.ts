import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [cloudflare({ inspectorPort: 41401 })],
  server: { host: "127.0.0.1", port: 8788, strictPort: true },
});
