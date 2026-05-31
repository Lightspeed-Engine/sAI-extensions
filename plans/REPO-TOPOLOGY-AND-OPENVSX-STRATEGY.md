# Repo Topology and OpenVSX Publish Strategy

Date: 2026-05-29
Owner: Samuel Elder
Status: DESIGN — pending operator approval. No git config, remote, or working-tree state has been modified by this audit.

---

## 1. Audit Findings (read-only)

### 1.1 Current state of `./`

| Fact | Evidence |
|---|---|
| Has zero commits on `main` | `git log` returns `fatal: your current branch 'main' does not have any commits yet` |
| Remote `origin` points to `https://github.com/Lightspeed-Engine/SAI-Cursor-Validation.git` | `git remote -v` |
| Index holds 37 staged blobs (1 modify + 36 add) | `git ls-files --stage \| wc -l` = 37 |
| The 36 `AD` entries are archived legacy extensions still in the index | Working-tree copies moved under `archive/2026-05-25-legacy-extension-flavors/items/` per `archive/.../REGISTRY.md` without `git rm` |
| `SAI-Codex-Governor/` is a NESTED git repo with its own history (`7d51950 Establish Codex Governor as a standalone product repo`) and no remote | `git -C SAI-Codex-Governor remote -v` is empty |
| `SAI-Claude-Governor/`, `SAI-OpenCode-GV/` have no `.git` of their own | inspected |
| Active publishables (per `HANDOFF.md`, `SAI-EXTENSION-STATUS-REPORT-2026-05-27.md`, `README.md`) are `SAI-Claude-Governor`, `SAI-Codex-Governor`, `SAI-OpenCode-GV` | docs |
| Legacy/archived: `claude-code`, `gemini-code`, `opencode-runtime`, `claude-governor`, `codex-governor`, `copilot-code`, `copilot-agents-nuget`, `cursor`, `cursor-activity`, `claude-governor.broken-*` | `archive/.../REGISTRY.md` |
| Operator plans live under `plans/` and are not yet tracked | `ls plans/` |

### 1.2 Current state of `SAI-Cursor-Validation/`

| Fact | Evidence |
|---|---|
| Remote correctly points at `https://github.com/Lightspeed-Engine/SAI-Cursor-Validation.git` | `git remote -v` |
| Branch `main` with real commit history | `git log --oneline -10` shows 10+ commits ending at `0621ff7 Pin bundled Socket.IO transitive versions.` |
| Has dirty working tree (modifications + untracked) — DO NOT TOUCH (parallel agent owns this) | `git status` |

### 1.3 The wrong-remote diagnosis

The `sai-extensions` working tree was initialized at some point with the `SAI-Cursor-Validation` remote — likely a copy-paste error or a `git clone` into the wrong directory followed by `mv .git` operations. The remote is unrelated to the contents of the working tree. **Pushing to it from here would corrupt the sibling project.** This is the operator's stated blocker.

---

## 2. Recommended Remote Topology

### 2.1 Repos (proposal)

| Repo | Working tree | Contents | Visibility | Purpose |
|---|---|---|---|---|
| `Lightspeed-Engine/SAI-Cursor-Validation` | `SAI-Cursor-Validation/` | Cursor activity correlator, Braid validation | public | unchanged — already correct |
| `Lightspeed-Engine/sai-extensions` | `./` | Monorepo: `SAI-Claude-Governor/`, `SAI-Codex-Governor/`, `SAI-OpenCode-GV/`, shared `core/`, `archive/`, `plans/`, `architecture/`, `docs/` | public on launch | governor extensions + design history |
| `Lightspeed-Engine/sai-extensions-internal` (optional) | sibling worktree or branch | operator handoffs, screenshots, raw event logs, session transcripts | private | non-publishable artifacts |

### 2.2 Recommendation: ONE monorepo, not many

Reasons:

1. The three governors share `core/` (xterm component, governance schemas, telemetry envelope). Splitting forces an npm package or git-submodule contortion the team does not need pre-launch.
2. The MVP boundary is identical across governors (see `README.md` — "Provider Extension MVP Boundary"). Coordinated version bumps are easier in one repo.
3. CI runs faster with a single workflow matrix.
4. OpenVSX publishes are independent per extension (each has its own `package.json` + version), so the monorepo does NOT prevent independent release cadence.

### 2.3 SAI-Codex-Governor nested repo decision

**Recommendation:** flatten — absorb its history into the parent monorepo using `git subtree add` (preserving the single commit `7d51950`), then delete `SAI-Codex-Governor/.git`. The Codex repo has exactly one commit and no remote; preserving lineage is cheap.

Alternative (operator's call): leave it nested and add a remote `Lightspeed-Engine/sai-codex-governor` as its own repo. Adds operational overhead; not recommended unless Codex needs an independent release lifecycle.

### 2.4 Plans / specs location

`plans/` (including this file and `REPO-CLEANUP-CHECKLIST.jsonl`) → **commit into `sai-extensions` repo** under `plans/` and `architecture/`. They document the gateway extension strategy and belong with the code they describe. The operator-private session logs (`HANDOFF-*.md`, `session-ses_*.md`, raw event `.txt` exports, screenshots) should either move under `archive/sessions/` (committed) or into the optional private repo. Default recommendation: **commit redacted handoffs, gitignore raw event/screenshot dumps**.

---

## 3. OpenVSX Publish Strategy

### 3.1 Publishable extensions

| Extension ID | Display name | Source dir | Version (current) | Status |
|---|---|---|---|---|
| `lightspeed.sai-claude-governor` | SAI Claude Governor | `SAI-Claude-Governor/` | 0.2.1 | publishable after tsc toolchain fix + Extension Host smoke |
| `lightspeed.sai-codex-governor` | SAI Codex Governor | `SAI-Codex-Governor/` | 0.1.2 | publishable after package contents audit |
| `lightspeed.sai-opencode-governor` | SAI OpenCode Governor | `SAI-OpenCode-GV/` | 0.1.0 | NOT YET — governance logic missing per HANDOFF.md and 2026-05-27 status report; hold publish until checkpoint/claim/incident logic ships |
| `lightspeed.cursor-activity` | Cursor Activity Correlator | `SAI-Cursor-Validation/cursor-activity/` | tracked separately | publishes from `SAI-Cursor-Validation` repo, NOT this one |

Internal-only (do not publish to OpenVSX):
- everything under `archive/2026-05-25-legacy-extension-flavors/items/`
- `claude-governor.broken-20260509-145506` (broken snapshot, retained for forensics)

### 3.2 Pre-publish gates (per extension)

Required before `ovsx publish`:

1. `npm ci` clean install passes.
2. `npm test` exits 0 (Claude currently blocked on missing `tsc` — must fix first).
3. `npm run package` produces a `.vsix` and `vsce ls` shows the expected file list.
4. VSIX contents audit: no `node_modules` bloat (the `files` field in each `package.json` is already scoped), no secrets, no leftover `.env`.
5. Version bump in `package.json` per semver; tag created on the monorepo as `<extension-id>-v<version>` (e.g. `sai-claude-governor-v0.2.2`).
6. `CHANGELOG.md` updated with the new version's entries.
7. Signed commit + tag from operator (Samuel Elder).
8. CI run on the tag passes (see 3.4).

### 3.3 Publish command shape

For each publishable extension, from the extension directory:

```
# token expected via env, never hardcoded
export OVSX_PAT="$OVSX_PUBLISH_TOKEN"   # ops-loaded from secrets store

# package
npx --yes @vscode/vsce package --no-dependencies -o dist/<extension-id>-<version>.vsix

# publish
npx --yes ovsx publish dist/<extension-id>-<version>.vsix -p "$OVSX_PAT"
```

Notes:
- Use `--no-dependencies` because each extension's `package.json` `files` field already scopes the artifact.
- Two separate steps (package then publish) so the same VSIX can be attached to a GitHub Release AND uploaded to OpenVSX without rebuilding.
- For Claude Governor, the `node-pty` native binary must be included (already enumerated in `package.json` `files`).

### 3.4 CI integration

**Target file:** `.github/workflows/publish-governors.yml` (new — separate from the existing Cursor activity `publish.yml`).

Trigger:
```
on:
  push:
    tags:
      - 'sai-claude-governor-v*'
      - 'sai-codex-governor-v*'
      - 'sai-opencode-governor-v*'
```

Jobs (matrix across the three governors, but each gated by the tag prefix):
1. Checkout, setup Node 20.
2. Install + test the targeted governor only.
3. Package VSIX.
4. Create GitHub Release with the VSIX attached.
5. Publish to OpenVSX with `OVSX_PAT` from repo secrets.
6. Post-publish smoke: `curl` OpenVSX API to confirm the new version is listed.

**Secrets required in GitHub repo settings:**
- `OVSX_PAT` — OpenVSX personal access token for the `lightspeed` namespace.
- (later) `VSCE_PAT` — Microsoft marketplace token, when targeting both.

### 3.5 Rollback strategy

OpenVSX does not support deletion of a published version (only unlist). Rollback path:

1. **Unlist the bad version** via the OpenVSX web UI (operator-only action).
2. **Publish a patch** with the previous good code under a higher version number (e.g. 0.2.2 → 0.2.3 that reverts 0.2.2's changes). This is the canonical fix; users on auto-update will roll forward to the good code.
3. **Tag the bad commit** with `revert/<extension>-v<version>` in the monorepo and add a `CHANGELOG.md` entry explaining the regression.
4. **Disable the broken extension** in `SAI-EXTENSION-STATUS-REPORT-*.md` so support knows.

For pre-publish failures (CI red on tag): delete the tag locally and remotely, fix, re-tag.

```
git tag -d sai-claude-governor-v0.2.2
git push origin :refs/tags/sai-claude-governor-v0.2.2   # DESTRUCTIVE on remote tag
```

This tag-deletion is destructive on the remote ref namespace but does NOT affect any branch history.

---

## 4. The 36 `AD` Entries — Explanation

Each `AD` is a file that was `git add`ed in some prior session and then physically deleted from the working tree without `git rm`. Specifically, on 2026-05-25 the operator (or an agent) moved `claude-code/`, `gemini-code/`, `opencode-runtime/` into `archive/.../items/` without updating the index. Result: the index still holds the old blobs at the old paths, the working tree has nothing there.

**These are intentional removals, not data loss.** The blobs are preserved both:

1. In the git object database (already hashed and stored, recoverable via `git cat-file`).
2. As actual files under `archive/2026-05-25-legacy-extension-flavors/items/<name>/`.

Recommended action: `git rm --cached` each path (already-deleted-from-fs side), then `git add archive/` to track the new archival home. This is captured in the cleanup checklist.

---

## 5. The Wrong Remote — The Fix

**Do NOT execute. Operator only.**

```
# 1) Backup current state of the index (snapshot for rollback)
git bundle create /tmp/sai-extensions-index-snapshot-$(date +%Y%m%d-%H%M%S).bundle --all 2>/dev/null || true
# (likely empty since no commits exist; harmless)

# 2) Verify intended target exists on GitHub
gh repo view Lightspeed-Engine/sai-extensions || gh repo create Lightspeed-Engine/sai-extensions --public --description "SAI provider-governor extensions monorepo"

# 3) Change the remote
git remote set-url origin https://github.com/Lightspeed-Engine/sai-extensions.git

# 4) Verify
git remote -v
```

After this, a normal `git push -u origin main` will work once the first commit lands.

---

## 6. Risks & Open Questions

1. **Codex nested repo lineage** — folding it in with `git subtree add` is the recommended path, but if Codex must remain a separately-released artifact long-term, leave it nested and give it its own GitHub repo. Operator decision.
2. **Plans repo privacy** — design docs include operator workflow details and may include token references. Recommend grep for secret-like strings before any commit to a public repo.
3. **OpenVSX namespace** — `lightspeed` publisher namespace on OpenVSX must already exist or be claimed by the operator before the first publish. Check via `https://open-vsx.org/namespace/lightspeed`.
4. **OpenCode Governor publish hold** — current 0.1.0 lacks governance logic. Publishing it as-is undermines the EXPECTED-vs-ACTUAL thesis. Recommend holding the OpenCode publish until governance modules ship.
5. **Cursor-Validation worktree dirty** — uncommitted modifications and untracked files exist in `SAI-Cursor-Validation/`. NOT touched by this audit. Parallel agent owns it.
6. **`Branding /` directory with trailing space** — exists at repo root. Likely intentional, but will cause CI/path-handling pain on some systems. Recommend rename to `Branding/` before first commit.

---

## 7. What This Audit Did NOT Change

Confirmed: no destructive operations, no remote modifications, no working-tree edits to either repo. The only files created are:

- `plans/REPO-TOPOLOGY-AND-OPENVSX-STRATEGY.md` (this file)
- `plans/REPO-CLEANUP-CHECKLIST.jsonl`

Verification commands the operator can run independently:

```
git -C ~/sai-extensions remote -v
git -C ~/sai-extensions status --short
git -C ~/SAI-Cursor-Validation remote -v
git -C ~/SAI-Cursor-Validation log --oneline -1
```
