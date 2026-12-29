// Run in the Worker package, after cf build. Check what will actually ship.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { basename } from "node:path";

const output = ".cloudflare/output/v1/workers/default";
const worker = JSON.parse(readFileSync(`${output}/worker.config.json`, "utf8"));
const { manifest, env, ...config } = worker;
assert.equal(manifest.mainModule, "index.js");
assert.equal(basename(process.cwd()), "pages");
assert.deepEqual(config, {
  name: "nearcited-pages",
  compatibilityDate: "2026-10-01",
  workersDev: false,
  observability: { enabled: true },
});
assert.deepEqual(Object.keys(env).sort(), ["SUPABASE_PUBLISHABLE_KEY", "SUPABASE_URL"]);
for (const item of Object.values(env)) {
  assert.equal(item.type, "text");
  assert.ok(item.value);
}
