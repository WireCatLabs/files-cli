### Security

- **Built on @wirecat/cli-core 3.8.7 and @wirecat/cli-base 3.1.7** (were 3.6.3 and 3.1.4). cli-base 3.1.7's
  cross-spawn 7.1.0 is past GHSA-ghv9-86vm-4v8m (critical). The release audit installs the packed package with npm,
  where a pnpm override does not reach. `files --help` now lists HubSpot among the tools it works with.
