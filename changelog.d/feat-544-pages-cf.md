### Changed

- The hosted Pages Worker now builds and runs with Cloudflare’s `cf` CLI and Vite. Its routes stay in the dashboard. CI checks the built configuration and performs a dry run before deployment.
- The repository guard now blocks production Worker deployments and secret changes through `cf`.
