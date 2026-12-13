### Security

- The release GitHub App's private key, `RELEASE_APP_PRIVATE_KEY`, moves from a repository secret,
  which a workflow on any branch could read, to an environment secret of `release`, whose
  deployment-branch policy admits only `main`. The Version workflow's job declares
  `environment: release` to read it; the workflow's header and README "Repository automation" say
  where the key lives and why.
