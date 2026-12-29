// Run in the Worker package, after cf build. Check what will actually ship.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { basename } from "node:path";

const output = ".cloudflare/output/v1/workers/default";
const worker = JSON.parse(readFileSync(`${output}/worker.config.json`, "utf8"));
const { manifest, env, ...config } = worker;
assert.equal(manifest.mainModule, "index.js");
const settings = JSON.parse(readFileSync("../api/deployment.json", "utf8"));
const text = (value) => ({ type: "text", value });
if (basename(process.cwd()) === "pages") {
  assert.deepEqual(config, {
    name: "nearcited-pages",
    compatibilityDate: "2026-10-01",
    workersDev: false,
    observability: { enabled: true },
  });
  assert.deepEqual(env, {
    SUPABASE_URL: text(settings.vars.SUPABASE_URL),
    SUPABASE_PUBLISHABLE_KEY: text(settings.vars.SUPABASE_PUBLISHABLE_KEY),
  });
} else {
  assert.equal(basename(process.cwd()), "api");
  assert.deepEqual(config, {
    name: "nearcited",
    compatibilityDate: "2026-10-01",
    compatibilityFlags: ["nodejs_compat"],
    workersDev: true,
    observability: { enabled: true },
    domains: ["nearcited.com"],
    assets: { notFoundHandling: "single-page-application", runWorkerFirst: ["/api/*", "/r/*"] },
    triggers: [
      { type: "scheduled", schedule: "0 9 * * *" },
      { type: "scheduled", schedule: "*/5 * * * *" },
      {
        type: "queue",
        name: "nearcited-scans",
        deadLetterQueue: "nearcited-scans-dlq",
        maxBatchSize: 5,
        maxBatchTimeout: 1,
        maxRetries: 3,
        retryDelay: 60,
      },
    ],
  });
  assert.deepEqual(env, {
    ...Object.fromEntries(
      Object.entries(settings.vars).map(([name, value]) => [name, text(value)]),
    ),
    ...(process.env.COMMIT ? { COMMIT: text(process.env.COMMIT) } : {}),
    ASSETS: { type: "assets" },
    SCAN_QUEUE: { type: "queue", name: "nearcited-scans" },
  });
  for (const file of ["index.html", "_headers", "line.js"]) {
    assert.ok(
      readFileSync(`${output}/assets/${file}`).equals(readFileSync(`../web/dist/${file}`)),
      `Worker assets differ from the web build at ${file}`,
    );
  }
}
