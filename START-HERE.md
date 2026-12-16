# MergeDuty internal handoff

MergeDuty has two independent ways to run locally. The **review comparison** can read one GitLab.com project on an authorised laptop. The **full dashboard** runs synthetic workflows. Neither path requires AI. Keep company settings, reports, screenshots and logs on the internal machine.

## Transfer by ZIP (the default)

The ZIP is the primary way to bring MergeDuty to an internal laptop. It needs no GitHub access and no credentials of any kind. Use the approved transfer channel for the ZIP. Get the outer `MergeDuty-internal.zip.sha256` checksum **through a different channel** than the ZIP itself (for example, read it to the recipient or post it where only your team can see it), so a changed ZIP can't arrive with a matching checksum. Compare the ZIP's SHA-256 with that checksum before extracting, then extract the entire ZIP into a new local directory. Open a terminal in the folder containing this guide. Replace `python3` below with `py -3.12` on Windows.

```sh
python3 start.py verify
python3 start.py rehearse
```

These commands work offline with Python 3.11 or newer. The first checks the packaged files against the manifest inside the ZIP. The second prints a local HTML file path. Open it in your browser. Expect three ready MRs, one without reviewers, one excluded draft and a matching pair for !101. The rehearsal only writes synthetic results under your home directory.

## Git updates (only with an approved read-only route)

Use this route only when the repository is public, or when your company has approved a **read-only deploy key** for it. Never add a personal GitHub token, password or SSH key to a company laptop; if neither condition holds, use the ZIP. Replace `REPOSITORY_URL` with the address your administrator gives you. Use a clean upstream clone for incoming updates and keep the company working copy separate. Run these commands from a parent directory approved for internal development.

```sh
git clone --single-branch --branch master -c push.default=nothing -c remote.origin.pushurl=disabled://origin -c protocol.disabled.allow=never REPOSITORY_URL mergeduty-upstream
git clone --no-local -c push.default=nothing -c remote.origin.pushurl=disabled://origin -c protocol.disabled.allow=never ./mergeduty-upstream mergeduty-work
git -C mergeduty-work remote -v
cd mergeduty-work
python3 start.py rehearse
```

The working copy's fetch address should point to the local upstream directory. Its push address should be `disabled://origin`. Leave the upstream clone free of internal files and commits. Keep internal code changes in the working copy. These settings prevent ordinary pushes to origin. An explicit different URL or a Git configuration change can bypass them. Use read-only credentials and company network controls where required.

For subsequent updates run the following from the parent directory.

```sh
git -C mergeduty-upstream pull --ff-only
git -C mergeduty-work fetch origin
git -C mergeduty-work log --oneline HEAD..origin/master
git -C mergeduty-work status --short
```

Review incoming changes before applying them. With a clean working copy and no divergent local commits use `git -C mergeduty-work merge --ff-only origin/master`. For a customised working copy inspect a commit with `git -C mergeduty-work show COMMIT_SHA` and use `git -C mergeduty-work cherry-pick -x COMMIT_SHA` for selected commits in dependency order. Replace COMMIT_SHA with the reviewed hash. Use `git -C mergeduty-work cherry-pick --abort` to cancel a conflicting pick. Keep any internal backup in approved company storage.

**Dashboard from Git** — The source checkout excludes generated assets. Use Node, pnpm and uv with approved dependency sources for this path. From the working copy run the following after initial checkout and after applying updates.

```sh
pnpm --dir web install --frozen-lockfile
pnpm --dir web build
cd backend
uv sync --locked --no-dev --no-install-project --python 3.12
cd ..
backend/.venv/bin/python start.py smoke
backend/.venv/bin/python start.py demo
```

On Windows use `py -3.12` for the portable commands and `backend\.venv\Scripts\python.exe` for the last two commands. The review comparison needs only Python 3.11 or newer. Jump to [Compare one repository](#compare-one-repository-on-the-internal-laptop) to set it up. The manifest verification command and prebuilt frontend apply only to the ZIP.

## Compare one repository on the internal laptop

Use a private working directory. By default this is `~/.mergeduty-pilot`. To select another location outside the extracted folder, append the same `--home PATH` to each command. Use a company-approved folder with access limited to your account.

1. Run `python3 start.py init`. This creates a private `pilot.toml` once. The sample project ID is deliberately invalid.
2. Open that file in a text editor. Enter the numeric GitLab.com project ID and the usernames in rotation order. Set the first day of this rotation, local timezone, holidays and absences. Keep dates unquoted. Remove example usernames. Use an IANA timezone available on the laptop. For Windows, install approved timezone data if needed. UTC is built in.
3. Run `python3 start.py check`. This validates the local file without accessing GitLab. Check the duty date before continuing.
4. With approval to read the project, run `python3 start.py watch`. Confirm the project number printed on screen. Enter a GitLab token limited to `read_api` at the hidden prompt. Keep it out of files and shell history. Ctrl+C cancels.
5. Open the reported `report.html` locally. Compare the ready count with GitLab's open, non-draft queue, then inspect one unassigned MR and a request authored by the duty engineer if present. Confirm reviewer sets and availability manually. Repeat at a consistent local time on working days for two weeks. Each invocation takes one snapshot and exits.

### Reading the results

The report asks who would review each open, ready MR if it arrived on the displayed duty date. It uses the existing rotation algorithm, weekdays, entered holidays, absences and author exclusions. On a weekend or holiday the comparison uses the next working day. The owner appears first in the suggestion. GitLab reviewers count as a set. An incomplete pair is flagged even if the available person matches.

A different pair can be legitimate. The comparison has no shift overrides, live calendar, workload overflow, review history, working-hour cutoff or handover context. It cannot measure historical assignment accuracy. A missing reviewer in this snapshot does not establish a missed assignment. Keep a note of explained differences before deciding whether to expand the pilot.

Only `watch` makes GitLab requests. It uses HTTPS GET for open merge requests at gitlab.com and refuses redirects. The GitLab response can include descriptions and other internal content. Only MR numbers, reviewer usernames, suggested names, the project number, dates and counts appear in local output. Each successful run replaces the latest report and updates daily totals in `project-<number>/history.json`. Running twice in a day replaces that day's counts. Use a new private folder when changing rotation rules. Keep one process per folder. Follow your team's retention policy when deleting local reports. No reviewer changes, comments, email, Slack, or external analytics are initiated by the comparison.

## Run the prebuilt ZIP dashboard with sample data

The frontend is prebuilt. The API requires Python 3.12 and approved Python packages. No Node installation or Docker is required to run this build. Choose either method below. Use an approved package mirror or a pre-populated cache.

**With uv**

```sh
cd backend
uv sync --locked --no-dev --no-install-project --python 3.12
cd ..
backend/.venv/bin/python start.py smoke
backend/.venv/bin/python start.py demo
```

On Windows use `backend\.venv\Scripts\python.exe` for the two launcher commands.

**With pip on macOS or Linux**

```sh
python3.12 -m venv .venv
.venv/bin/python -m pip install --require-hashes -r requirements.txt
.venv/bin/python start.py smoke
.venv/bin/python start.py demo
```

**With pip on Windows PowerShell**

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install --require-hashes -r requirements.txt
.\.venv\Scripts\python.exe start.py smoke
.\.venv\Scripts\python.exe start.py demo
```

The sample calendar uses Europe/Amsterdam. If system timezone data is unavailable, install the approved `tzdata` package into the virtual environment before running smoke. When package downloads are blocked, ask IT to prepare Python 3.12 wheels matching the target OS and CPU from `requirements.txt`. Add `--no-index --find-links PATH_TO_WHEELS` to the pip install command. The ZIP does not carry a Python interpreter or third-party wheels.

Smoke checks the API, role permissions, the featured review, a restart, separate local state files and the exported assets without listening on a port. Demo serves [sign-in](http://127.0.0.1:8000/sign-in) on this laptop only. Stop with Ctrl+C. Each demo session uses temporary sample state. Restart for a clean run. Keep real credentials out of the dashboard.

## Manual acceptance without AI or Node

| Test | Expected result |
|---|---|
| Sign in as the duty engineer. Open an MR with Enter. Narrow the window and press Escape. | Focus returns to the same request if still visible. Check that the drawer allows vertical scrolling. |
| Sign in as manager. Start a swap on Rotation. Resize from 1280 to 900 px and back. | The target day stays selected. Cancel without publishing. |
| Edit a message in Manage → Templates. Narrow below 960 px. Switch between edit and preview. | The draft survives. Save and Send a test wait for the current checks. Discard the change. |
| Open Insights and compare the last column in Team. | Row labels stay visible. Scroll the table independently of the page. |
| Check Today and Manage at 125% and 150% zoom in both themes. | The navigation adapts, actions remain reachable and text stays legible. |
| Sign in as admin, then as an engineer. | Manager controls are restricted according to role. |

For automation with Node and local Chrome, install the locked frontend dependencies with `pnpm install --frozen-lockfile` inside `web`. Keep the fresh demo running on port 8000. From `web` run `node scripts/laptop.mjs`, `node scripts/journeys.mjs` and `node scripts/a11y.mjs` with `A11Y_BASE=http://127.0.0.1:8000`. Set `CHROME_PATH` to the local executable if needed.

## Troubleshooting

| Symptom | Action |
|---|---|
| Verification fails | Extract a fresh copy. Compare the ZIP digest again with the checksum you received separately. |
| Port in use | Run `start.py demo --port 8010` with the virtual environment's Python and use the printed address. |
| Invalid configuration | Check the numeric ID, dates, timezone, distinct usernames and spelling of fields. Compare with `pilot.example.toml`. |
| 401, 403 or 404 | Check token expiry, SSO access, membership and project ID with the internal administrator. |
| 429 or server error | Wait at least the indicated interval. Run watch again. |
| TLS or connection error | Verify the approved network and certificate trust with IT. This client connects directly to gitlab.com. |
| Behind a proxy, or a TLS inspection certificate | `watch` connects directly to gitlab.com and does not read proxy variables. Ask IT for a network path to gitlab.com, or for the company root certificate to be trusted by this Python (for example in the system store). Never turn certificate checks off. |
| An old report is still displayed | Check its timestamp. Failed GitLab reads preserve the previous report. Reload after a successful read. |

## Boundaries for engineering

The comparison and demo use separate inputs and separate state. The dashboard still needs a persistent database, a live ingestion path, scheduling, reconciliation, verified notification delivery and deployment operations before taking responsibility for a team's queue. Keep the existing reviewer bot active. This package has no command to take over real assignments.

For future source development see [the build plan](docs/BUILD-PLAN.md), [requirements](docs/PRD.md) and [deployment](docs/DEPLOYMENT.md). For separate frontend development servers, set NEXT_PUBLIC_API_BASE to the local API origin. The packaged build uses same-origin requests. Keep the original ZIP as a baseline. Never repackage private settings, data, logs or credentials for external review.
