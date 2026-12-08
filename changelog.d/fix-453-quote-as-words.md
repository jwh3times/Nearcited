### Fixed

- A quoted answer on the Answers tab and in an audit reads as words. ChatGPT writes the pages it
  cited into its answer as Markdown links, and a quote showed them whole, address and tracking
  parameter included, which also used up the quote's 280 characters before it reached the
  business's name. An answer is now read with each link turned into its words before it is
  matched, quoted and searched for phone numbers, so digits in a link's address are no longer taken
  for the business's phone. Google's AI Mode answers no longer carry the `[Highlight start]` and
  `[Highlight end]` markers DataForSEO returns around a highlighted phrase. Quotes stored before
  this are shown the same way, with what is left of a link they were cut inside dropped.
- The sources line under a quote names each site once. A site the answer cited more than once is
  followed by a numbered link to each of its pages, as in `yelp.com (1, 2, 3)`, so every cited page
  is still shown and can be opened; a screen reader reads each number as "yelp.com, page 2".
