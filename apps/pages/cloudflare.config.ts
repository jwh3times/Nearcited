import { bindings, defineConfig } from "cf/config";
import settings from "../api/deployment.json" with { type: "json" };

// ADR 0019. Keep the apex exclusion and catch-all in the dashboard. No routes here.
export default defineConfig(({ mode }) => ({
  worker: {
    name: "nearcited-pages",
    compatibilityDate: "2026-10-01",
    entrypoint: "src/index.ts",
    workersDev: false,
    observability: {
      enabled: true,
    },
    env:
      mode === "development"
        ? {
            SUPABASE_URL: bindings.secret(),
            SUPABASE_PUBLISHABLE_KEY: bindings.secret(),
          }
        : {
            SUPABASE_URL: bindings.text(settings.vars.SUPABASE_URL),
            SUPABASE_PUBLISHABLE_KEY: bindings.text(settings.vars.SUPABASE_PUBLISHABLE_KEY),
          },
  },
}));
