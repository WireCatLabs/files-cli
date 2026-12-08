# When something goes wrong

Start with the symptom, run the check, then retry the command. Keep the error code and the profile name for a
support request.

| Symptom | What to do |
| --- | --- |
| Not sure what is set up | Run `files doctor`. It reads no keyring and uses no network. |
| `files` is not found | Open a new terminal, and check that npm's global folder is on `PATH`. |
| "name a profile" | Put the profile first, as in `files personal config show`, or set `WCFILES_PROFILE`. |
| The settings file does not read | `doctor` lists every problem in the file under `config.issues`. Run the `config unset` each one gives, or fix the file by hand. |
| `doctor` lists `files.problems` | Other users of the computer can read `config.json` or enter its folder. Run each `chmod` that `doctor` prints after "to make it private:". `doctor` never changes a file mode itself. |
| `doctor` lists `problems` and exits 1 | A notes folder is missing, overlaps another one, or has no folder ID. Run the command `doctor` prints after each problem, such as `files folders update <id> <new path>` for a folder that moved. |
| A write is refused | The profile's permissions or `WCFILES_READ_ONLY` stop it; see [settings](configuration.md#permissions). |

Never paste a token, a password or private content into a support request.
