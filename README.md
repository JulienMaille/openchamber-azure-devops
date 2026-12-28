# openchamber-azure-devops

Azure DevOps Repos Git host extension for [OpenChamber](https://github.com/openchamber/openchamber) (`>= 2.12.0`).

Adds **Azure DevOps** (`ext-azure-devops`) next to GitHub, GitLab, Gitea, Forgejo and Gerrit in **Settings → Integrations**: pull requests on the Issues and PRs board, branch badges, PR diffs and walkthroughs, review votes, threaded comments, merge, and worktrees started from a pull request.

## Features (v0.2.5)

- **Pull requests** — list and filter (open / merged / closed / all, created by me, review requested, text search), preview with description, labels, reviewers, votes, commits and activity.
- **Create, edit, retarget** — open a PR from the Git panel, change title/description, move the base branch, draft ↔ ready, abandon ↔ reactivate.
- **Merge** — merge (no-fast-forward), squash or rebase, checked against the head commit you reviewed.
- **Reviews** — Approve (vote +10) and Request changes (vote −10), with the review text posted as a PR comment. Azure DevOps refuses votes while a pull request is a draft; publish it first (voting on a draft is refused with a clear message).
- **Comments** — general PR comments, replies in file threads, resolve / reopen threads, and edit / delete your own comments.
- **Labels and reviewers** — add or remove PR labels and reviewers from the picker. Azure DevOps Repos has no repository label catalog, so the label picker offers the labels already in use on recent pull requests; reviewer candidates come from the members of the project's teams.
- **Checks** — the Checks dialog shows the pipeline builds triggered for the PR (`refs/pull/<number>/merge`, newest build per definition), the PR statuses and the branch-policy evaluations (build validation policies are skipped because their builds are already listed), with a summary on the preview.
- **Work items as issues** — the Issues tab lists the project's work items (open / closed / all, assigned to me, created by me, text search), with preview, comments, title/body editing, tags, single assignee, and close / reopen. Work item links are not recognized when pasted in chat (their URLs carry no repository path).
- **Diff** — unified diff rebuilt from the PR iterations (edits, adds, deletes, renames, binary files flagged), per-file original/modified contents.
- **Navigation** — branch PR badges, `#number` recognition for `https://<org>.visualstudio.com/<project>/_git/<repo>/pullrequest/<number>` links, PR attached to a new session, checkout in a worktree.

Not there yet: fork pull requests (only read in lists/previews), on-premises Azure DevOps Server, pending review drafts, closing work items with a reason. Provider reads only use GET on OpenChamber's outbound proxy; the work item list uses the reporting revisions endpoint for that reason (capped at 40 pages per read).

## Install

[![Install in OpenChamber](https://img.shields.io/badge/OpenChamber-install-2f6feb)](openchamber://extensions/install?url=https%3A%2F%2Fgithub.com%2FJulienMaille%2Fopenchamber-azure-devops.git)

1. Open **Settings → Extensions**.
2. Paste `https://github.com/JulienMaille/openchamber-azure-devops.git` (or a release ZIP, or the folder path of a clone) into **Folder, ZIP, or URL** and choose **Add**. On desktop, the badge above opens the app with that repository in the add dialog.
3. Allow the permissions (**Acts as the Git host Azure DevOps**, **Run a local service** with `git`) and enable it.

Git installs follow the `main` branch; append `#v0.2.5` to the URL to pin a tag. Updates are offered in Settings → Extensions when `version` in `package.json` rises. Release ZIPs are attached to the [Releases](https://github.com/JulienMaille/openchamber-azure-devops/releases) page.

## Connect your organization

1. In Azure DevOps, create a **Personal Access Token** with **Code (Read & write)** and **Pull request threads (Read & write)** (Full access also works).
2. In OpenChamber, open **Settings → Integrations → Azure DevOps** and add an instance: `https://<organization>.visualstudio.com`.
3. Enter any non-empty username without `:` (your email or `pat` works) and the token as the password.

### Why `visualstudio.com` and not `dev.azure.com`?

An extension Git host only receives the instance origin when OpenChamber checks a token, and Azure DevOps has no endpoint that validates a token without the organization in the path (`https://dev.azure.com/{org}/_apis/connectionData`). The legacy per-organization hostname carries the organization, so the token check, board, badges and links all work there. The REST API and Git answer on that hostname too.

Use remotes of the form `https://<organization>.visualstudio.com/<project>/_git/<repo>`:

```bash
git remote set-url origin https://contoso.visualstudio.com/Alpha/_git/Repo
```

Do not keep the `contoso@` prefix Azure DevOps puts in its clone dialog: OpenChamber's Git transport refuses credentials in remote URLs (the extension account supplies them). Links pasted from the modern `dev.azure.com` web UI are not recognised; links on the organization hostname are.

### SSH remotes

Extension Git hosts have no SSH address setting yet ([openchamber#7733](https://github.com/openchamber/openchamber/issues/7733)), and `ssh.dev.azure.com` is a different hostname. Until that lands, either use the HTTPS remote above or link a Git identity to the Azure DevOps account and pick it on the repository once.

## How it works

The extension is a guest service (`src/main.ts`, bundled to `service/main.js`). OpenChamber keeps the token and injects it through its outbound proxy; the service only talks to REST paths on the instance origin.

- `src/coords.ts` — parses Azure DevOps addresses. Repository paths look like `[prefix/]<project>/_git/<repo>`; OpenChamber's repository coordinates split on the last slash, so `owner` is `<project>/_git` (including the `_git` segment) and `name` is the repository. URL templates and REST calls derive from the original remote.
- `src/ado.ts` — Azure DevOps REST 7.1 calls (pull requests, threads, reviewers, labels, iterations/changes, items, refs, builds, PR statuses, teams, connection data, work items, work item comments).
- `src/ci.ts` — maps PR builds and statuses to the Checks DTO and summary.
- `src/mapping.ts` — maps Azure DevOps DTOs to OpenChamber's, including iteration changes to a unified diff and work items to issues.
- `test/fake-ado.mjs` — in-memory Azure DevOps stand-in; the suite runs the built service through a stand-in for OpenChamber's outbound proxy, the way the SDK example does.

## Development

```bash
npm install --include=dev
npm run typecheck
npm run build
npm test
npm run check:guest   # requires bun
```

`service/main.js` is committed so the extension installs straight from the folder or a Git URL.
