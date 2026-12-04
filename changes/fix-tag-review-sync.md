### Fixed

- **`files sync` no longer fails on a tag too close to one you have.** A note tagged `#budgets` beside notes tagged
  `#budget` made the whole sync fail with `tag-review.required` and exit 1, on every later sync too, though the notes
  were stored; the tags of the notes after it were not stored at all. Now the note is stored with its other tags,
  the close tag is not created, and the sync succeeds. The report names it (`tag not added: budgets in … — too close to
  the tag budget`; `tags_held` with `--json`) on each sync until the file changes it. Tags that differ only by case,
  `#Budget` and `#budget`, were already one tag (cli-core 3.13.0, cli-base 3.2.8).
