### Fixed

- The smoke test that runs after each deploy failed from v1.7.66 although the deploy succeeded. It
  looked for the Overview's score by a style the redrawn Overview no longer has. It now finds the
  score by its "Visibility" heading, as a reader does.
