import { bindings, defineConfig, triggers } from "cf/config";
import settings from "./deployment.json" with { type: "json" };

const [daily, sweep] = settings.crons;
if (!daily || !sweep || settings.crons.length !== 2)
  throw new Error("Expected daily and sweep schedules.");

// cf reads .dev.vars only for secret bindings. Never inherit live text values in dev.
export default defineConfig(({ mode }) => ({
  worker: {
    name: "nearcited",
    compatibilityDate: "2026-10-01",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint: "src/index.ts",
    workersDev: true,
    domains: ["nearcited.com"],
    observability: { enabled: true },
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*", "/r/*"],
    },
    triggers: [
      triggers.scheduled({ schedule: daily }),
      triggers.scheduled({ schedule: sweep }),
      triggers.queue({
        name: settings.queue,
        deadLetterQueue: "nearcited-scans-dlq",
        maxBatchSize: 5,
        maxBatchTimeout: 1,
        maxRetries: 3,
        retryDelay: 60,
      }),
    ],
    env: {
      ...(mode === "development"
        ? {
            SUPABASE_URL: bindings.secret(),
            SUPABASE_PUBLISHABLE_KEY: bindings.secret(),
            SUPABASE_SECRET_KEY: bindings.secret(),
            PROVIDER_MODE: bindings.secret(),
            APP_URL: bindings.secret(),
            COMMIT: bindings.secret(),
            EMAIL_FROM: bindings.secret(),
            EMAIL_REPLY_TO: bindings.secret(),
            OPENAI_API_KEY: bindings.secret(),
            ANTHROPIC_API_KEY: bindings.secret(),
            DATAFORSEO_LOGIN: bindings.secret(),
            DATAFORSEO_PASSWORD: bindings.secret(),
            MAPBOX_TOKEN: bindings.secret(),
            RESEND_API_KEY: bindings.secret(),
            REVIEW_REQUESTS_FROM: bindings.secret(),
            RESEND_WEBHOOK_SECRET: bindings.secret(),
            REVIEW_STOP_KEY: bindings.secret(),
            REVIEW_LINK_KEYS: bindings.secret(),
            STRIPE_SECRET_KEY: bindings.secret(),
            STRIPE_WEBHOOK_SECRET: bindings.secret(),
            CONNECTIONS_KEY: bindings.secret(),
            WORDPRESS_LOCAL_ORIGIN: bindings.secret(),
            CLOUDFLARE_HOSTNAMES_TOKEN: bindings.secret(),
            CLOUDFLARE_ZONE_ID: bindings.secret(),
            GOOGLE_CLIENT_ID: bindings.secret(),
            GOOGLE_CLIENT_SECRET: bindings.secret(),
          }
        : {
            SUPABASE_URL: bindings.text(settings.vars.SUPABASE_URL),
            SUPABASE_PUBLISHABLE_KEY: bindings.text(settings.vars.SUPABASE_PUBLISHABLE_KEY),
            PROVIDER_MODE: bindings.text(settings.vars.PROVIDER_MODE),
            APP_URL: bindings.text(settings.vars.APP_URL),
            EMAIL_FROM: bindings.text(settings.vars.EMAIL_FROM),
            EMAIL_REPLY_TO: bindings.text(settings.vars.EMAIL_REPLY_TO),
            CLOUDFLARE_ZONE_ID: bindings.text(settings.vars.CLOUDFLARE_ZONE_ID),
            ...(process.env.COMMIT ? { COMMIT: bindings.text(process.env.COMMIT) } : {}),
          }),
      SCAN_QUEUE: bindings.queue({ name: settings.queue }),
      ASSETS: bindings.assets(),
    },
  },
}));
