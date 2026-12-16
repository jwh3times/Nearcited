### Changed

- CI browser tests and deployment smoke tests now cache headless Chromium and install system
  packages only if Chromium fails to render a blank page. This avoids waiting on the Ubuntu
  package mirror when the runner already has the libraries Chromium needs.
