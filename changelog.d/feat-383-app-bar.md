### Changed

- The web app's sidebar gives way to an app bar across the top, so every signed-in page has the
  full width. The bar holds:
  - a location switcher, which names the open location, where it is and its place in the list
    ("2 of 4"), or All locations and the organization on other pages. It opens the list of every
    location with its score, whether it is paused and how many actions wait there, with All
    locations and Add location.
  - links to All locations (with how many locations the plan allows), Connections (with how many
    are not working) and, for the operator, Operator.
  - an account menu with the email, the role in the organization, Account settings, Plans and
    pricing, the theme, the policy links with Contact, and Sign out.
- The theme is chosen as Device, Light or Dark in place of the two-way toggle. Device follows the
  device's own setting, from the first paint and whenever the device changes, and is kept as no
  choice at all. A Light or Dark already chosen in a browser stays chosen.
- At phone width the app bar folds into a menu, and the switcher and account menu open stacked
  inside it. The operator's read-only bar and the sample-data banner show as before.
