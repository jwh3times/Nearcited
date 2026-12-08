### Fixed

- The browser test "moves between the tabs by click, by arrow key and by address" no longer fails
  about one run in 120. Its check of the highlighted name on the Answers tab needed a sample answer
  that named the business, and the sample data names it by a draw seeded with the location's id, so
  a new location's six answers could all leave it out. A new helper, `withNamedAnswer` in
  `apps/e2e/support/account.ts`, makes one of the latest scan's answers name the business, and the
  test checks the highlight in that answer. The product and its sample data are unchanged.
