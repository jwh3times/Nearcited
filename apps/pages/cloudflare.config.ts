import { bindings, defineConfig } from "cf/config";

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
            SUPABASE_URL: bindings.text("https://vjzwlvinotphwkrugthn.supabase.co"),
            SUPABASE_PUBLISHABLE_KEY: bindings.text(
              "sb_publishable_0QuNzqQvzgrx_I107ryqFw_Lsx4Ho4S",
            ),
          },
  },
}));
