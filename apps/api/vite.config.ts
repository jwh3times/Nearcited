import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig, normalizePath } from "vite";
import { prepareTuning } from "../../scripts/prepare-tuning.mjs";

const tuning = resolve(import.meta.dirname, ".tuning/tuning.json");
prepareTuning(resolve(import.meta.dirname, "../.."));

export default defineConfig({
  plugins: [
    cloudflare({
      inspectorPort: 41400,
      // Apply the built site's _headers locally too, including the cross-site line.js rules.
      experimental: { headersAndRedirectsDevModeSupport: true },
    }),
    {
      // Vite serves files in publicDir before Cloudflare sees them. Honor the script's
      // exact-path rule here too. The plugin handles the SPA fallback at /wordpress/return.
      name: "local-line-headers",
      apply: "serve",
      configureServer({ config, middlewares }) {
        const asset = (file: string) => readFileSync(resolve(config.publicDir, file));
        const rules = asset("_headers").toString().split(/\r?\n/);
        const start = rules.indexOf("/line.js");
        if (start < 0) throw new Error("Missing /line.js in the built site's _headers.");
        middlewares.use((req, res, next) => {
          if (req.url?.split("?")[0] !== "/line.js" || !["GET", "HEAD"].includes(req.method ?? ""))
            return next();
          res.setHeader("Content-Type", "text/javascript");
          for (const line of rules.slice(start + 1)) {
            if (!/^\s+\S/.test(line)) break;
            const colon = line.indexOf(":");
            res.setHeader(line.slice(0, colon).trim(), line.slice(colon + 1).trim());
          }
          res.end(asset("line.js"));
        });
      },
    },
    {
      name: "check-worker-tuning",
      apply: "build",
      generateBundle(_, bundle) {
        // The assets build has no Worker entry point.
        if (this.environment.name === "client") return;
        const included = Object.values(bundle).some(
          (file) => file.type === "chunk" && file.modules[normalizePath(tuning)]?.renderedLength,
        );
        if (!included) this.error("The Worker did not bundle the prepared tuning.");
      },
    },
  ],
  server: { host: "127.0.0.1", port: 8787, strictPort: true },
  publicDir: "../web/dist",
  resolve: { alias: { "nearcited-tuning": tuning } },
});
