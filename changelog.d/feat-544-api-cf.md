### Changed

- The API Worker now uses Cloudflare’s `cf` CLI and Vite for local development, builds and deployment. Use `/cdn-cgi/local/scheduled` to test a schedule locally.
- Both Workers and the setup scripts read public deployment settings from `apps/api/deployment.json`. The build checks the packaged assets, bindings, schedules and queue settings before deployment.
