### Fixed

- The customer wording and privacy case tests give the same result on any date. They would have
  started failing on December 18, 2027 and December 18, 2029, as the records they use expired, and
  blocked every merge. The product itself works correctly (#569).
