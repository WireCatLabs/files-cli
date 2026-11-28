# Install

Install `files` once on each computer where you or an agent use it. You need Node.js 22.16 or a later 22.x, or 24 or later; Node 23 is not supported.

```sh
npm install -g @wirecat/files-cli
files --version
```

Check the installation, then pick a profile name for your account, such as `personal`:

```sh
files doctor
```

`doctor` needs no network and opens no keyring. It shows the version, where settings live, the profiles that
exist, whether other users of the computer can read the settings, and whether each notes folder is there, has an
ID and stays apart from the others. Next: [use it](usage.md).
