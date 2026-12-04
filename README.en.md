# dsh-session-workspaces

[中文](README.md) · **English**

**A workspace panel for DeepSeek Harness sessions.** Every repository and every checkout a session touched — which branch each one sits on, and which merge request it belongs to — is right there in the conversation header and the right sidebar, so you never have to scroll back through a transcript to remember what you actually worked on. The TAPD stories, bugs and tasks you pasted into the session are listed there too.

![The workspace panel in the DSH right sidebar](docs/sidebar.png)

*Repository names, paths and MR numbers in the screenshot are sample data.*

## Why

One session rarely stays inside one repository: fix an endpoint in the backend, adjust a label in the frontend, then poke at the plugin itself. When it is time to open the MR, roll back, or tell someone which branch you are on, you have to scroll back through the whole session — and the branch names and MR numbers you saw back then are no longer on screen.

dsh-session-workspaces keeps that information where you cannot miss it:

- A chip in the conversation header always names the session's workspaces and branches.
- Click it and the right sidebar opens the **Workspaces** panel, one card per workspace.
- Each card carries the branch, the path, the remote address and the merge request — the MR is one click away.
- The bottom of the panel lists the TAPD links you posted in this session, tagged by story / bug / task, ready to open.

## What you get

- **Header chip**: a single workspace reads `branch icon + repo name | branch`; several read `2 workspaces | 2 branches`, with a small dot when any of them has a merge request.
- **Right-sidebar panel**, one card per workspace: current branch, checkout path (one-click copy), remote address (the whole line is a link), MR list.
- **Noise can be hidden**: an eye button on a card hides that workspace from the panel, and the collapsed `hidden` row at the bottom restores it (see below).
- **One workspace can hold several branches**: the branch on the card is the one the checkout sits on; when a session worked on a service and a job side by side, every merge request names its own source branch, and a `+N branches` tag says how many more branches have no merge request at all.
- **The MR is the only action on a card**: one request per branch, one row each (`#128` / `!34` + its source branch + state), left-aligned into a list so the numbers and states can be scanned down one column; only when there is none do you get the dashed `New MR` fallback. The two are mutually exclusive, and a closed MR no longer appears at all (see below).
- **The state sits on the row, so nothing has to be opened to see it**: the one still under review reads at full strength with a green `Open` on the right; a merged one is dimmed across the whole row, says `Merged`, and sorts to the bottom of the list — one glance tells you what is left to do. When the state cannot be read, neither end says anything rather than pretending it is open.
- **One card per repository, not per checkout**: when the repository also has a working-branch checkout, only that one is shown (see below).
- **This session's TAPD links**: the stories, bugs and tasks you pasted, de-duplicated and listed by type at the bottom of the panel (see below).
- **Hands off your repositories**: it reads the session log and runs `git` queries; the only thing it writes is its own hide list.
- Light and dark themes, Chinese and English UI.

## Install

### From the plugin market

Once **dsh-market** lists it, install it from *Plugins → Plugin market* inside DSH.

### Manual install

```bash
dsh plugin --profile desktop add github:16bh/dsh-session-workspaces
```

Pinned to a release:

```bash
dsh plugin --profile desktop add github:16bh/dsh-session-workspaces#v0.3.0
```

For local development use `link:` (edits take effect immediately, no reinstall):

```bash
dsh plugin --profile desktop add link:/path/to/dsh-session-workspaces
```

Restart DSH afterwards; the workspace chip then appears in the conversation header.

## What the host returns

The host half (`index.js`) collects every working directory mentioned in the session log and probes each one with `git`:

| Field | Meaning |
| --- | --- |
| `name` / `path` | Workspace name and absolute path (same-named workspaces get a disambiguating suffix) |
| `branch` / `detached` / `commit` | Branch the checkout sits on, whether HEAD is detached, the commit |
| `branches` | Every branch this workspace touches: the checkout's own first, then each request's source branch, de-duplicated |
| `mrBranches` | The set of source branches behind the requests (the checkout's own branch excluded); de-duplication uses it to decide whether two workspaces are watching the same requests |
| `isWorktree` / `worktreeName` | Whether the checkout is a git worktree, and its name |
| `remote` | Parsed hosting platform: `host`, `projectPath`, `webBase`, `kind` (gitlab / github / gitee / unknown) |
| `mrCreateUrl` | Deep link that opens a new MR with `source_branch` prefilled |
| `mrs` | MRs found in the session log, de-duplicated by `iid`, each with its `state` (`opened` / `merged` / empty when unreadable; closed ones are not returned) and its own source `branch` (resolved through `refs/merge-requests/<iid>/head`, GitHub: `refs/pull/<iid>/head`) |
| `current` | Whether this is the session's current working directory |
| `sessionWorkspace` | Whether DSH created this checkout for the session (from the worktree-created record in the log); kept in preference to others when de-duplicating |
| `cwds` / `sources` | Matching working directories and where they were found |

The top level also carries `cwd`, `gitAvailable`, `generatedAt`, and `tapd` — the TAPD links the user posted in this session, shaped `{ url, kind, id }` with `kind` being `story` / `bug` / `task`. TAPD does not belong to any repository, so it sits beside `workspaces` rather than inside one of them.

## Interaction

- **Opening it**: clicking the header chip asks the host to expand this plugin's tab in the right sidebar; clicking again only refocuses the already-open tab (there is exactly one). The tab stays mounted, so switching away and back keeps scroll position and refresh state.
- **Several workspaces**: cards stack vertically, and any workspace with an MR carries a dot; no extra switcher is needed.
- **No git workspace**: the chip reads `directory name | not git`, and the panel explains the situation and shows the current working directory.
- **De-duplication**: several checkouts of one repository collapse into one — a master/main copy gives way to the working branch, and checkouts aimed at the same merge request give way to the one DSH created for the session (next section).
- **MR and "new MR" never coexist**: a card that already has an MR does not also offer the create link — two links doing the same thing only make the reader choose. Nor are there secondary "open branch" / "repository home" buttons: the remote address line is the link.
- **On a card**: copy path, refresh in the corner; the branch is displayed but has no copy button. The footer states where the data comes from and shows the reason when a refresh fails.
- Every external link uses `target=_blank` and `rel="noreferrer noopener"`.

## One card per repository

A project often has two checkouts side by side: the dev one you actually work in, and a master/main one kept for comparison or release work. To a reader those are the same workspace, so the plugin de-duplicates before returning:

- **Same repository** is decided by the parsed remote (`host/projectPath`, shared by both clones); without a remote it falls back to `repositoryPath` (a main checkout and its worktrees share the same git common directory).
- **When any checkout in the group sits off master/main** (a dev branch, a feature branch, a `codex/*` branch, a detached worktree — the name does not matter), the other checkouts that sit on master/main are dropped: they were the starting point, not the workspace.
- **Membership follows the branch the checkout sits on, not the branches its requests came from**: a master checkout carrying a merge request points at a dev branch elsewhere, and judging it by that would stop it from looking like master, leaving it beside the worktree of that same branch.
- **The checkout the session is currently in is not dropped**, even when it sits on master; a group where every checkout sits on master/main is returned unchanged, so two same-named master clones still show both.
- **Checkouts aimed at the same merge requests collapse too**: the source branches are resolved per checkout, so a checkout that merely passed through the repository gets the same branches written on it and reads as a second workspace working on the same requests. This is the DSH panel, so **the checkout DSH created for the session wins** — that is where the session runs, and work parked in another checkout is context. A session without a checkout of its own (older sessions, no worktree) falls back to the one sitting on that branch; with neither, the branch is only context and they all stay.

De-duplication runs before name disambiguation — otherwise the two same-named checkouts would first be prefixed with their parent directories and no longer look like the same repository.

## Closed merge requests are not shown

The MR on a card is "the thing to do now". A closed one is history, so its link leaves the card.

- **Where the state comes from**: one `glab api` (GitLab) / `gh api` (GitHub) call per `iid`, reusing the CLI credentials already on the machine — the plugin stores no token of its own. The answer is cached for 60 seconds.
- **Only `closed` is dropped**: `merged` still shows, because a merged MR is the record of the work this session did — the row is simply dimmed, says `Merged`, and sorts to the bottom, so it reads apart from the ones still waiting. To drop it too, add one filter in `annotateMergeRequests`.
- **Unknown state keeps the link**: no `glab` / `gh`, no login, or no answer from the platform means the state is unknown, and the link stays. One extra link beats hiding real work.
- **The branches are unaffected**: a closed MR's source branch still counts in `branches` (shown by `+N branches`), so closing an MR never makes the workspace look like it never worked on that branch.

## This session's TAPD links

TAPD addresses pile up in a conversation, and scrolling back to find the right one is tedious. The bottom of the panel collects them into one list: a type badge (story / bug / task), the number, and a link.

- **Only what you posted counts**: only `user/message` events with `source.kind === 'user'` are read — links repeated in an assistant reply, addresses printed by a tool, and injected messages such as AGENTS.md or a scheduled task are all ignored.
- **Only full links**: the host must end in `tapd.cn` (`www.tapd.cn` and its subdomains). A bare number is not a link, and another site's path merely containing `tapd.cn` is not either.
- **Both UIs are understood**: `tapd_fe/<workspace>/story/detail/<id>` and the older `<workspace>/prong/stories/view/<id>` are the same item, and likewise for bugs (`bug/detail`, `bugtrace/bugs/view`) and tasks (`task/detail`, `prong/tasks/view`).
- **De-duplicated by type plus number**: pasting both the new and the old address of one story yields one row, linked to the last address you used.
- **Anything else is dropped**: an iteration card or a saved view is not a story, bug or task, and is not padded into an "other" bucket.
- **Links only**: the plugin holds no TAPD credential, so it shows no title, status or owner — it will not claim what it cannot verify.

## Hiding a workspace

A session often mixes the repository you are actually changing with ones you merely peeked at. The eye button on a card hides that workspace; a collapsed `N hidden` row then appears at the bottom of the panel, which expands to list the hidden entries and to restore any of them.

The hide list is **global** and lives in `~/.dsh/session-workspaces/config.json` (override the directory with `DSH_SESSION_WORKSPACES_DIR`):

```json
{ "hidden": ["acme/design-system", "playground", "/Users/<user>/project/scratch"] }
```

An entry may be a remote project path (`acme/design-system`), `<host>/<projectPath>`, an absolute path, or a repository name — both the directory name (`ds`) and the remote project name (`design-system`) count; a workspace is hidden when any entry matches, so hand-editing and the panel button write the same thing. A leading `~` is expanded, and a broken file is treated as "nothing hidden" instead of emptying the panel.

## How workspaces are discovered

Evidence is collected from strongest to weakest, then each hit is collapsed to its repository with `git rev-parse --show-toplevel` (subdirectories and worktrees converge automatically):

1. the session's `cwd`, plus `working-directory/change` and `plugin:worktree/created` events in the session log;
2. directories named explicitly in tool arguments: `workdir`, `cwd`, `directory` (bash / shell / worktree-style tools);
3. the `file_path` of file tools (read / write / edit / grep / glob), mapped to its repository;
4. `cd <dir>` inside shell commands.

A directory that was only looked at with `git -C <dir> log` — never entered, never read or written — is not a workspace; that is someone else's repository. For the same reason arbitrary absolute paths in a command do not count (otherwise `/opt/homebrew` or `node_modules` would be collected), and one-off clones or worktrees under `/tmp` and `/private/tmp` are filtered out. A worktree is labelled with its worktree name, e.g. `storefront-admin · 277c`.

## HTTP route

The host registers two routes:

```
GET  /session-workspaces/api/state?sessionId=<id>
POST /session-workspaces/api/hidden      body: {"key": "acme/design-system", "hidden": true}
```

GET returns `{ ok: true, value: { ... } }` on success and `{ ok: false, error: { code, message } }` on failure (an unknown session is a 404 `not_found`). Responses are cached per `sessionId + session.seq`.

POST adds or removes `key` from the hide list and returns `{ ok: true, value: { hidden: [...] } }`; it only writes the config file and never touches a repository.

## How it is wired

`cordis.patch.yml` mounts the host half; `client.js` registers two client slots:

- `conversation.session.header.utilities` — the header chip;
- `sidebar.right.pane.tab` — the panel body itself, together with a `sidebarRightTabs.register` entry for `kind: 'session-workspaces'`; the chip calls `sidebarRight.openTab('session-workspaces')`.

That is why `dsh.client.inject` in `package.json` has to include `@deepseek-ai/dsh-client-ui-sidebar-right`: the sidebar service must register before this plugin.

## Limitations

- Workspaces come from the evidence above; the plugin does not scan the disk. A repository that was only glanced at — never entered, never read or written — does not show up.
- MRs are recognised from links in the session text (`/-/merge_requests/<id>`, `/pull/<id>`); each `iid` is then checked once with `glab` / `gh` so that closed MRs can be dropped. An MR whose state cannot be read is still shown.
- TAPD links are shown with their type and number only: titles and states would need a TAPD Open API personal token, and the plugin does not take over your credentials.
- A local `git` binary is required; without it the panel degrades to a "not git" notice.
- Without a recognisable remote (no origin, or a self-hosted domain) only the branch is shown, and no MR entry is offered.

## License

MIT
