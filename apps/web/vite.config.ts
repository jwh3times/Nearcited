import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  build: {
    // The licences of the packages the build bundles ask that their notice go wherever a copy
    // does. So the licence of every bundled package is written to one file, which is served
    // beside the app, and `index.html` says where it is.
    license: { fileName: "third-party-licenses.md" },
    // A minified build drops every comment, the short licence notices in a package's own code
    // among them. Those are kept: some name code inside a package that the package's licence
    // file does not, so the file above would not carry them.
    rolldownOptions: { output: { comments: { legal: true } } },
  },
  // This project's ports on a shared machine (`docs/agents/local-runs.md` "Ports"). `strictPort`
  // makes a taken port an error instead of a quiet move to the next one, which auth redirects
  // would miss.
  server: {
    port: 5573,
    strictPort: true,
    // The API is the Worker, run by `wrangler dev` on 8787, and so is the question a
    // review request's link opens on the way to the review form.
    proxy: { "/api": "http://localhost:8787", "/r/": "http://localhost:8787" },
  },
  preview: { port: 4573, strictPort: true },
});
