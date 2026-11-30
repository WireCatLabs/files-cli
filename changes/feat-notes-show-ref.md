### Fixed

- **An agent can open a note by the `ref` a search hit gave it.** Over MCP, `notes show` now takes `ref` in place of
  `note`, as the show commands of cli-core already do. The command line keeps its plain argument. Built on
  @wirecat/cli-core 3.5.1 (was 3.4.0), whose `takesRef` makes this possible.
