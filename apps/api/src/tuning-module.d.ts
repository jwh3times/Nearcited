/**
 * `nearcited-tuning` is the file scripts/prepare-tuning.mjs writes, apps/api/.tuning/tuning.json.
 * Vite maps the name to it (see "alias" in vite.config.ts). It is unknown on purpose:
 * `resolveTuning` validates it.
 */
declare module "nearcited-tuning" {
  const bundled: unknown;
  export default bundled;
}
