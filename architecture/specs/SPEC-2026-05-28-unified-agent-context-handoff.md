# SPEC: Unified Agent Context Handoff (UACH)

**Date:** 2026-05-28
**Status:** DRAFT — for review before implementation
**Author:** Operator + Claude
**Related:** SELDER context_checkin/context_checkout pattern, local-compendium store, claude-dcp, opencode `experimental.chat.messages.transform`

---

## 1. Problem

Today, agent context is **siloed by runtime**:

- Claude Code keeps transcripts under `~/.claude/projects/<slug>/<sid>.jsonl`
- opencode keeps its own session state in `~/.local/share/opencode/`
- Codex (when used) keeps its own
- SELDER project blocks are reachable but only from agents wired with `selder-mcp`
- `local-compendium/` is a parallel copy/store that already exists but is not the canonical handoff surface

The effect: when a Claude session runs out of tokens, switching to Codex or opencode to continue means **losing the working context**. Compaction destroys detail without giving the next runtime a clean handoff. Parallel agents (swarms) cannot safely share a working block without race conditions.

The opportunity: SELDER already solved the hard part for shared LSE blocks — **read-modify-write under a principal lock**. The remaining work is to (a) generalize it to per-session transcripts, (b) wire it into Claude Code, opencode, and Codex so they all read/write the same canonical store, and (c) build the **cold-start orientation flow** that lets a fresh agent figure out what it should be working on without re-prompting the user for everything.

---

## 2. Mental model

Borrow SELDER's lifecycle, generalize the storage:

```
checkout(project, principal) → block
  (mutate in memory)
checkin(project, principal, updates)
  (release lock, persist)
```

But:

- Storage is a **canonical local store** (`local-compendium/` proposed), not a single huge JSON document.
- Layout is **per-project, per-block, JSONL** — same shape Claude Code already writes.
- Lock semantics survive process death (file lock + heartbeat, expire after N minutes of silence).
- Reachable by **any runtime** through a thin adapter: Claude Code hook, opencode plugin, Codex shim, future MCP server.

The SELDER server stays canonical for **LSE-governed blocks** that span agents. UACH covers everything else (per-session transcripts, ad-hoc projects, cross-runtime handoffs).

---

## 3. Phase 1 — Cold-start orientation

**Trigger:** fresh Claude agent (no `--continue`, no session loaded). Hook fires on `SessionStart`.

**Flow:**

1. Hook launches a **deep-narrow opencode subagent** with the `Project Orienteer` profile.
2. The opencode subagent reads the canonical store, identifies the **10 most-recently-touched projects**, generates a one-line title + 3 keyword bullets per project, writes to `~/.cache/uach/recent-projects.json` (TTL 1 h).
3. If the cache file is fresh, skip step 2 and use it as-is.
4. Hook injects the list as `additionalContext` so Claude's first response is:
   > "What are we working on? Recent projects:
   > 1. **SELDER context manipulation** — checkin/checkout, JSONL pruning, hook patterns
   > 2. **LSE inference routing** — sonnet default, haiku for narrow profiles
   > 3. ..."
5. User responds (likely with enough keywords to disambiguate).
6. Claude matches user's response to one project from the list with high confidence → calls `uach checkout <project>` → loads the project's block into context.
7. If overlap (2+ projects match), Claude **asks for clarification** before loading.
8. If user describes work that **spans 2+ projects**, Claude proposes a **forward-only hybrid project**: see §6.

**Non-goals for Phase 1:**
- No automatic loading without user confirmation. The user always picks.
- No cross-runtime yet. This is Claude only.

---

## 4. Phase 2 — Continuation flows

Same primitives, different triggers:

| trigger | behavior |
|---|---|
| `claude --continue` | Hook detects this on `SessionStart`. Loads the previous session's block from the canonical store. Compares last-saved-state vs current Claude state. If they diverged (other agent edited), surface the diff to the user before merging. |
| `PreCompact` | Hook checks out the active project block, applies the Curator pruning rules, checks in the pruned version. Compaction then proceeds against the pruned in-memory transcript. |
| `PostCompact` | Hook injects a reminder summarizing what's in the canonical block but not in the current compacted context, so Claude knows where to look. |
| Parallel agents (swarm) | Each agent takes a **distinct sub-block** (`project_uuid:swarm-N`). The parent block is read-only during the swarm. On swarm completion, a `merge` operation folds the sub-blocks back into the parent under a single lock. |

Race-condition story: the lock is file-level + per-block. Sub-blocks for parallel work are different files, so no contention during the swarm. Merge is serialized through the parent lock at the end.

---

## 5. Phase 3 — Cross-runtime handoff

The endgame: any agent runtime can pick up any session.

**Mechanism:**

- A single canonical store (`local-compendium/projects/...` proposed) with JSONL transcripts per session, indexed by `project_uuid`.
- Each runtime ships a thin **adapter** that knows how to:
  1. Resolve "the current project" from its session state
  2. `checkout` → load block, lock it
  3. Translate the block's transcript_lines into the runtime's native message format on the way in
  4. Translate the runtime's outgoing messages back to the canonical line format on the way out
  5. `checkin` → release lock with updates

**Adapters needed:**

| runtime | adapter | status |
|---|---|---|
| Claude Code | `~/.claude/bin/uach-claude.py` + `SessionStart`, `PreCompact`, `PostCompact`, `SessionEnd` hooks | to build |
| opencode | `~/.config/opencode/plugins/uach/` plugin (uses `experimental.chat.messages.transform`) | partial — `selder-context-prune` is the template |
| Codex CLI | shim TBD — needs investigation into Codex extension surface | unknown |
| Anything else | conform to the **UACH wire format** (see §7) | n/a |

**Handoff scenario (canonical):**
1. Claude is mid-task, hits 90% of context budget.
2. User runs `/handoff` slash command. Hook does a final checkin with `state: handoff_ready`.
3. User launches Codex (or opencode), points it at the same `project_uuid`.
4. Codex's adapter sees `state: handoff_ready`, checks out, translates lines into Codex format, resumes.
5. Codex finishes the task, checks in.
6. User returns to Claude later, `--continue`, sees the work Codex did via the canonical store.

---

## 6. Hybrid projects (forward-only merge)

When the user's incoming work spans 2+ projects:

- Create a **new project_uuid** with `parents: [uuid_a, uuid_b]`.
- The new project's transcript_lines start empty (or with a single "merged from" line).
- The old projects' lines are **not copied** — they stay where they are. The new project just *references* them via `parents`.
- Any UACH lookup for the new project optionally walks `parents` for context (read-only).
- Future work goes into the new project. The old projects continue independently if anyone else picks them up.

This avoids the "merge conflict hell" of forking transcripts. The branch point is a UUID; before it, lineage; after it, new history.

---

## 7. UACH wire format

Canonical JSONL line shape (a transcript line on disk):

```json
{
  "id": "ulid-or-uuid",
  "project_uuid": "<project>",
  "block_uuid": "<sub-block or parent>",
  "turn": 42,
  "timestamp": "2026-05-28T16:00:00Z",
  "principal": "claude:<sid> | opencode:<sid> | codex:<sid> | human:operator",
  "role": "user | assistant | tool_use | tool_result | tool_error | system | curator_note",
  "model": "claude-opus-4-7 | gpt-5 | gemma-3 | ...",
  "signature": "sha256-of-content-for-dedup",
  "stale": false,
  "pinned": false,
  "content": { /* runtime-native message body */ },
  "refs": ["ids of lines this one builds on"]
}
```

Required: `id`, `project_uuid`, `turn`, `timestamp`, `principal`, `role`, `signature`, `content`, `schema_version`.
Optional: `block_uuid`, `model`, `stale`, `pinned`, `refs`, `cost_attribution`, `state`.

`cost_attribution` shape: `{provider: string, tokens: {input, output, cache_read, cache_creation}, dollars_estimated: number}`. Cross-runtime project totals come from aggregating this field across all lines for a `project_uuid`.

`state` covers EXPECTED/ACTUAL lifecycle (per §10d): `expected | confirmed | refuted | retracted | handoff_ready`.

Adapters translate runtime-native messages **into** this format on write and **out of** it on read. The canonical store never has to know what a "Claude tool_use" looks like — only the adapter does.

> **Schema versioning is load-bearing.** Every line carries `schema_version`. A separate append-only registry at `<store>/_schema/versions.jsonl` records every schema change with `{version, ts, principal, change, signed}`. Consumers MUST reject or upgrade lines whose `schema_version` they don't recognize. This registry is itself a UACH artifact, signed, and surviving alongside the data it describes.

> **Cross-runtime continuity is structural, not semantic.** A single comprehensive standard eliminates *translation* loss, but cannot create concepts a runtime never had (opencode has no `subagent_type`, Codex has no Claude permission system, etc.). Handoff preserves what every cooperating runtime can express; runtime-specific intent that exceeds the standard is acknowledged as not crossing the boundary. This is a known and accepted limit, not a bug.

---

## 8. Components

| component | purpose | runtime | trust requirement |
|---|---|---|---|
| **Canonical store** | filesystem layout under `local-compendium/projects/<project_uuid>/blocks/<block_uuid>.jsonl` | none (just files) | filesystem perms |
| **UACH lock manager** | flock-based, per-block, heartbeat-extending | shared library (Python + TS port) | local user only |
| **Project Orienteer profile** | narrow-deep opencode agent — scans store, ranks recency, emits cached short list | opencode + local model | none |
| **Curator profile** | narrow-deep agent (already built) — qualifies lines as keep/drop | Claude Haiku or opencode | none |
| **Claude adapter** | `SessionStart`, `PreCompact`, `PostCompact`, `SessionEnd` hooks + `~/.claude/bin/uach-claude.py` | Python | local |
| **opencode adapter** | plugin, `experimental.chat.messages.transform` + lifecycle hooks | TS/Bun | local |
| **Codex adapter** | TBD | unknown | TBD |
| **SigAuth bridge (Phase 3+)** | when handoff crosses host boundaries, sign blocks with the existing Fandangler trust root | Python | TALONS mesh principal |

The SigAuth bridge is **deferred** until cross-host handoff is needed. For Phase 1–3 on a single host, filesystem perms are sufficient.

---

## 9. Relationship to SELDER

- SELDER **stays** as the canonical store for **LSE-governed project blocks** that already use `selder-mcp`. No change.
- UACH **adds** a parallel store for **per-session and per-agent** transcripts that don't fit SELDER's "shared decision document" model.
- An LSE project that *also* wants UACH semantics can do both: SELDER block holds the decisions/specs; UACH block holds the transcripts.
- Lock semantics are **the same shape** so an agent fluent in one understands the other. Adapter code can be shared.

The split: SELDER for **structured shared-decision artifacts**; UACH for **conversation history**.

---

## 9a. Relationship to BAMS — local-compendium as airlock

In LSE, `local-compendium/` is the **staging / airlock** for BAMS (the canonical agent memory). UACH design holds in either deployment context:

| context | `local-compendium/` role |
|---|---|
| Gateway products (SAI-Claude-Governor, Cursor Validation, UACH-as-extension) | **canonical store** — there is no BAMS boundary because the gateway runs without LSE |
| Full LSE | **airlock** — content stages here, then promotes to BAMS over TALONS after validation |

**The promotion flow (LSE only):**

1. Any agent writes through its UACH adapter into `local-compendium/`.
2. Content is signed and present, but **not yet canonical**.
3. **Validators run at the boundary** between local-compendium and BAMS:
   - Schema validation (wire format conformance, required fields, schema_version recognized)
   - Tag / classification validation (values from the registered taxonomy)
   - Slop classifiers (input quality, role match, provenance — see §10h)
   - Hallucination detection (§10h)
   - SigAuth signature verification (Fandangler trust root)
   - Classification + JIT ACL application
4. Validated content **promotes** into BAMS via TALONS.
5. Repos reference BAMS content via `.bams.ref` pointers.

**Zero-trust at the boundary.** Every line is validated independently regardless of source. Every classifier runs against every input regardless of which agent submitted it. No "trusted runtime" shortcut, no implicit allowlist. Fits the Trust pillar directly.

**Why this matters for the design:** the validators described in §10d (security model) and §10h (hallucination + slop) are the **same code in both contexts** — they just sit at a different boundary. In gateway products, validators run at the local-compendium **write** boundary. In LSE, they run at the local-compendium → BAMS **promotion** boundary.

Same files, same wire format, same validators. The deployment determines what's canonical.

---

## 10. Open questions (decide before implementation)

| # | question | status |
|---|---|---|
| 1 | Where does the canonical store live? (`local-compendium/projects/...` proposed) | open |
| 2 | Recency ranking input for Orienteer (mtime? last checkin? both?) | open |
| 3 | Hybrid project merge depth (recursive parent walk? cap at 1? configurable?) | open |
| 4 | Heartbeat interval and lock TTL (UACH proposes 5 min TTL + 2 min heartbeat) | open — inconsistent with SELDER's 8 h auto-expire; resolve in §10d |
| 5 | What does a Codex adapter look like? | open — Phase 3 blocked on Codex extension surface research |
| 6 | Handoff handshake — does `state: handoff_ready` need a richer protocol (e.g. `handoff_to: codex`)? | open |
| 7 | Sub-block strategy for swarms (per-agent sub-blocks vs shared block with per-line principal?) | open |
| 8 | Trust posture cross-host (defers to SigAuth/Fandangler per [[gv-reuses-fandangler-trust-root]]) | resolved — yes |
| 9 | Cache TTL for the Project Orienteer (1 h proposed) | open |
| 10 | Format negotiation when a runtime can't represent a line type (drop, summarize, refuse?) | resolved — see "structural not semantic" note in §7 |
| 11 | JIT unanticipated-work path: manual fallback vs strict defer | open — Phase 5 design review |
| 12 | Lifecycle target multiplier | deferred — measured at end of Phase 2 (see §10e) |
| 13 | Orienteer fragility (single point of failure + recency-only fails at 3 weeks) | open — Phase 1 design |

---

## 10a. Upstream dependencies — what UACH consumes vs builds

UACH is a **glue layer**, not a competing monitoring stack. Several systems in the LSE / SAI ecosystem already serve the five pillars and already have working surfaces. UACH must consume them, not duplicate them.

### Consumed (do not rebuild)

| upstream | UACH section it replaces | how UACH consumes it |
|---|---|---|
| **AI-Spy daemon** (`MCP/mcp_server/agent_detection_daemon.py`) | §10f cognitive health monitoring | Subscribe to AI-Spy event stream for live agent tracking, token/tool/failure observability. UACH's own health JSONL is **out**; we consume AI-Spy. |
| **Braid** (durable evidence timeline, WebSocket) | parts of §10b canonical store, §10f durable audit | Use Braid as the canonical ACTUAL evidence timeline. UACH writes through Braid's ingest API, doesn't maintain its own append-only log. |
| **Shufti** (repo geography map) | Phase 1 Orienteer's project-area concept | Orienteer queries Shufti for "which code areas exist" and overlays Braid's "which agents touched each area recently" to build the ranked project list. |
| **SAI-Claude-Governor's EXPECTED/ACTUAL model** | §10d poisoning defense — claim/decision quarantine | UACH adopts Governor's EXPECTED/ACTUAL separation directly. Claims are EXPECTED until ACTUAL evidence confirms; only confirmed claims pin. Governor stays the single source of truth for this construct on the Claude track. |
| **SELDER error codes catalog** (`core/shared/selder-error-codes.json` in SAI-Cursor-Validation) | UACH-invented error codes | UACH error codes register in the existing catalog with appropriate prefixes (proposal: `UACH-xxxx`). No parallel code namespace. |
| **SELDER server** (for LSE-governed blocks) | nothing in UACH-only scope | SELDER stays canonical for shared decision artifacts. UACH covers per-session and per-runtime transcripts. **LSE-SELDER integration is deferred** — addressed in a follow-up spec. |

### Built (UACH's actual deliverables)

- **Canonical block layout** for per-project transcripts (the `project_uuid → blocks/<block_uuid>.jsonl` filesystem layout in `local-compendium/`).
- **Cross-runtime adapters** — Claude Code hooks, opencode plugin, Codex shim (TBD) — that translate runtime-native messages into the UACH wire format on the way in and back out.
- **Orienteer profile** — narrow-deep agent that produces the "what are we working on?" short-list by consuming Shufti + Braid (not by re-implementing them).
- **Handoff handshake** — the protocol that lets one runtime check in a block in `state: handoff_ready` and another runtime pick it up.
- **JIT ACL glue** — Keycloak role check + per-line classification filter at the store boundary. Reuses existing SigAuth keys.
- **Service Technician** — Claude Code repair surface (already built; see §10g).

### What UACH is NOT
- Not a monitor of agent activity (that's AI-Spy).
- Not the durable evidence timeline (that's Braid).
- Not a repo geographer (that's Shufti).
- Not a deception detector (that's Governor).
- Not a workflow / decision artifact store (that's SELDER).

UACH ties these together for the **cross-runtime handoff** use case. Without that focus, the spec collapses into "another monitoring system," which the LSE ecosystem already has.

---

## 10b. Context assembly — sources and rules

The canonical store is the **destination** for assembled context. The **sources** an assembler reads from depend on runtime. This section documents what Claude knows today (so a future Project Orienteer can be primed). Other runtimes contribute their own equivalents.

### Claude Code — what to read, in priority order

| source | path | what it carries |
|---|---|---|
| **Active session transcript** | `~/.claude/projects/<slug>/<sid>.jsonl` | every assistant + user turn, tool_use blocks, sidechain subagent records, `message.model`, `message.usage`. Append-only — survives compaction. |
| **Subagent split files** | `~/.claude/projects/<slug>/<sid>/subagents/agent-*.jsonl` (+ `.meta.json`) | full subagent conversations when split out of the main JSONL. Meta sidecar carries `agentType` and `description`. |
| **Tool-result overflow** | `~/.claude/projects/<slug>/<sid>/tool-results/<token>.txt` | full text of any tool output that exceeded the inline cap; transcript line references it by path. |
| **Auto-memory** | `~/.claude/projects/<slug>/memory/MEMORY.md` + individual `<slug>.md` files | persistent user/feedback/project/reference memories indexed in `MEMORY.md`. |
| **CLAUDE.md (project)** | `<project>/CLAUDE.md` | project-specific instructions injected into every session for that cwd. |
| **CLAUDE.md (user)** | `~/.claude/CLAUDE.md` | user-wide instructions. |
| **Settings (4 scopes)** | `/etc/claude-code/managed-settings.json` → `~/.claude/settings.json` → `<project>/.claude/settings.json` → `<project>/.claude/settings.local.json` | hooks, permissions, model defaults, statusLine. Effective config is the merge. |
| **Agent definitions** | `~/.claude/agents/*.md` + `~/.claude/plugins/**/agents/*.md` | available subagent profiles with their tool restrictions and model pins. |
| **Skills** | `~/.claude/skills/*/SKILL.md` + `<project>/.claude/skills/*/SKILL.md` | invocable capabilities, frontmatter describes triggers. |
| **Hook logs (operator-added)** | `~/.claude/logs/model-changes.jsonl` and similar | append-only event ledgers from our hooks. |
| **Session reports** | `~/.claude/reports/<sid>.md` | per-session task/token reports written on `SessionEnd`. |
| **Plans** | `~/.claude/plans/*.md` | plan files from plan-mode. |

### Sibling runtimes — equivalents to discover

| runtime | conversation history | settings | extension surface |
|---|---|---|---|
| opencode | `~/.local/share/opencode/<…>` (verify before assembly) | `~/.config/opencode/opencode.json` | plugins under `~/.config/opencode/plugins/` |
| Codex CLI | TBD — research required for Phase 3 | TBD | TBD |
| SELDER | `_load_context_document()` over Socket.IO | server `config.yaml` | `selder-mcp` tools |

### Assembly rules

1. **Always read the canonical store first** — it's the merged, signed, curated truth.
2. **Runtime-native sources are fallbacks** when the canonical store has gaps (e.g. very fresh writes the curator hasn't seen yet).
3. **De-dup by `signature`** when merging multi-source content. Never trust two sources to be identical without verification.
4. **Pinned lines are never dropped during assembly**, even if a curator suggested otherwise.
5. **Older-than-cycle content is loaded read-only.** Edits to historical lines require an explicit user confirmation and create a successor block, not an in-place rewrite.
6. **Signed content is preferred over unsigned** when both exist for the same line ID. See §10d for the trust model.

---

## 10b₁. Transparency by default — surface, don't hide

**Principle:** every piece of data UACH (or any cooperating runtime) collects automatically must be **first-class queryable and human-readable** by default. Hidden data is a Trust + Transparency pillar violation, not a feature.

**What this changes from current Claude Code behavior:**

| data class | currently | UACH treatment |
|---|---|---|
| Tool call inputs (full) | session JSONL, not surfaced | first-class lines, queryable via Grafana panel |
| Tool call outputs + overflow files | partial visibility | full content link or inline, browsable |
| Thinking / reasoning | gated, often hidden | optional surfacing via dashboard toggle, always recorded |
| Subagent conversations | split JSONL files, hard to navigate | rendered as nested timeline under parent block |
| Hook executions + outputs | invisible unless wrapped in systemMessage | logged as `role: hook_event` lines with full output |
| Auto-memory writes | file appears, no event log | every write emits `role: memory_write` line with reason |
| Tool result overflow | filename only | full content one click away |

**Mechanism:** every collected datum becomes a UACH wire-format line at the time of collection. Lines go into the canonical store; the Grafana surface presents them. Nothing is "internal" or "transient" — if a runtime collects it, the canonical record shows it.

**Pillar mapping:** Trust (user can verify what the system saw), Transparency (every action visible), Governance (Governor's EXPECTED/ACTUAL has complete ACTUAL feed), Sustainability (no parallel "hidden" data that bloats hidden state), Cooperative Intelligence (next runtime to pick up sees the full history, not the curated demo).

This is a hard requirement, not an aspirational one. Any UACH feature that hides data fails the Transparency pillar review.

---

## 10c. JSONL is the de facto standard

All project documentation, transcripts, audit logs, change records, and context blocks produced under UACH are **JSONL** (one JSON object per line, newline-delimited, UTF-8, no trailing comma).

Rationale:
- Streamable — readers can process line by line without parsing the whole file.
- Append-only — natural fit for transcripts and audit logs.
- Filter-friendly — `grep`/`jq` can extract subsets without loading everything into context.
- Already the format Claude Code, opencode, and SELDER write transcripts in. No translation cost.
- Tool-friendly — every adapter, every plugin, every hook can produce/consume it without special libraries.

Markdown is still acceptable for **prose-only artifacts** (SPECs, READMEs, the spec you are reading now). Anything that records **events, decisions, or state changes over time** is JSONL.

**Line shape contracts:**
- Conversation/transcript lines: §7 wire format.
- Audit lines: at minimum `{ts, principal, action, target, signature?}`.
- State change lines: at minimum `{ts, principal, from, to, reason}`.

Any new artifact type adds its line shape to this spec before going to production. No ad-hoc field invention in deployed code.

---

## 10d. Security model

UACH is a system with persistent shared state across agents. Every threat model assumes a hostile actor can read or write the store.

### Identity

Every principal — human, agent, automation — registers in **SigAuth** and **Keycloak**:

- **SigAuth** issues an Ed25519 keypair per principal. Reuses the existing Fandangler trust root (see [[gv-reuses-fandangler-trust-root]]). Sign every checkin operation; verify on read.
- **Keycloak** holds the role assignments. Realm: `uach`. Roles: `reader`, `curator`, `editor`, `pinner`, `merger`, `auditor`, `admin`.
- Agents identify themselves with `principal: <runtime>:<sid>` and prove it with a signature; the runtime's session is bound to a Keycloak token at start.

### JIT access control

Reading a block fetches a **per-line ACL**:

- Each line carries an optional `classification` field: `public | internal | sensitive | secret`.
- Each requesting principal carries roles from Keycloak. The store filters lines whose classification exceeds the principal's role at read time.
- Time-bounded escalation: a curator role can be granted to a specific agent for a specific block for a specific TTL (default 30 min) by a human operator with the `pinner` role. No standing curator rights.
- Sub-block scope: an agent that needs `editor` rights gets them for one `block_uuid`, not the whole store.

**Implementation approach:** JIT permissions = **SigAuth token + state machine** driven by **pre-defined phase grants**. Each phase declares which principals get which roles on which blocks; phase entry triggers the grant, phase exit revokes. Mid-session reclassification is avoided because classifications are fixed for the phase. This handles ~90% of cases with low ongoing complexity.

> **Open question (Phase 5):** how to handle **unanticipated work** — handoff to a runtime not in the phase plan, operator one-off escalation, an agent discovering it needs access outside its phase. Two candidate paths:
> 1. **Manual fallback** — operator issues a short-TTL grant via CLI / UI; audited like everything else.
> 2. **Strict defer** — Phase 5 ships state-machine grants only; emergent work blocks until the phase plan is updated.
>
> Decision deferred to Phase 5 design review.

### Poisoning and corruption defense

The threat: an agent (compromised or hallucinating) writes false content that other agents later trust as fact.

UACH adopts **SAI-Claude-Governor's EXPECTED/ACTUAL model** as the foundation here. Claims do not become fact until evidence confirms them. The mechanisms:

| defense | mechanism | comes from |
|---|---|---|
| **EXPECTED/ACTUAL separation** | claims enter as `role: claim, state: expected`; only confirmed by an `actual` line (signed evidence) do they move to `confirmed`. | Governor model, generalized cross-runtime. |
| **Provenance** | every line is SigAuth-signed by its author principal; readers can attribute. | UACH built-in. |
| **Quarantine for new claims** | `state: expected` lines are excluded from default context loads until promoted to `confirmed` by a co-signed ACTUAL or by a `pinner` principal. | Governor model. |
| **Pinning requires human or two-agent consensus** | `pinned: true` cannot be set by a single agent unilaterally; requires a `pinner` principal or a co-signed line. | UACH built-in. |
| **Curator runs are logged with SELDER error codes** | every drop decision lands in Braid via WebSocket ingest, tagged with `UACH-CURATOR-xxxx` codes registered in `core/shared/selder-error-codes.json`. Drops are reversible by replaying. | SELDER error code pattern (consumed). |
| **Diff review before merge** | parent-block merges require diffing the candidate against the current parent; large or unsigned diffs trigger operator review via Governor's incident logging. | Governor incident surface. |
| **Scheduled integrity sweeps** | a background job verifies all signatures across the store on a 24h cadence and flags drift. Drift events land in Braid. | UACH built-in. |
| **Versioned store** | block files are append-only on disk. Compaction produces a new file; the old one is retained for N days for rollback. | UACH built-in. |

Regular maintenance:
- **Daily**: integrity sweep (signature verification, dangling-reference check).
- **Weekly**: curator audit (review of drop decisions for false positives).
- **Monthly**: ACL drift review (which agents have which roles, who granted them, are any escalations still active).

---

## 10e. Long-lived agents and cognitive health

UACH's stated goal includes substantially longer agent lifecycles than current limits permit. This is achievable up to a point — **curation buys 2–5× effective context capacity, not 100×**. The model's underlying context window is still the hard ceiling. Be honest about that boundary.

> **Lifecycle target — TBD.** A specific multiplier ("median session length 4× current") cannot be set responsibly without prototype measurement. Target is **deferred to a baseline established at the end of Phase 2**, then committed to in a spec revision before Phase 3 starts. Until then, "substantially longer" is descriptive intent, not a contract.

### What curation actually helps with

- Removing tool-call noise and old errored inputs (5–30 % savings, easy win)
- Compressing completed work into summaries while preserving decisions verbatim (10–40 % savings, model-driven, see DCP)
- Dropping duplicates and stale lines (1–10 % savings, mechanical)
- Holding pinned content under any pressure (preserves quality even as quantity drops)

### Failure modes of long-lived agents

| symptom | likely cause | UACH mitigation |
|---|---|---|
| **Hallucinations** | context contains contradictory or compressed-too-aggressively claims | Pinning + signature provenance + claim quarantine |
| **Lethargy / slow turns** | context is large enough to slow inference per token | Curator pruning, sub-block isolation |
| **Repetitive answers** | model is "looping" on a stale summary that lost the disambiguating detail | Diff review on summaries; require pin to preserve detail |
| **Lost decisions** | compaction summarized a decision into noise | Decisions are `role: decision`, exempt from automatic compression |
| **Drift from user intent** | extended sessions accumulate small misalignments | Periodic intent-anchor injection (re-read the original user goal each N turns) |

### Lifecycle policy

- A session is considered **healthy** while curator drop rate < 10 % per turn (high drop rate signals noise saturation).
- A session is considered **at risk** between 10–25 % drop rate. Trigger: operator alert; suggest handoff or hibernation.
- A session is **degraded** above 25 % drop rate. Trigger: force handoff to a fresh agent in the same project; suspend the current agent.
- Hibernation: an at-risk session can checkin its block, pause, and be resumed by a fresh agent later that loads from the canonical store.

---

## 10f. Cognitive health monitoring — consumed from AI-Spy

A long-lived agent must produce **proof of cognitive condition**, not vibes. UACH does **not** build its own monitoring stack — it consumes **AI-Spy** (`MCP/mcp_server/agent_detection_daemon.py`), which already tracks live agent activity, token consumption, tool usage, and failure rates, and streams events into Braid via WebSocket ingest.

### What AI-Spy provides today (already running)

- Live tracking of which agents are active, in which areas of the codebase
- Token consumption per agent / per session
- Tool-call frequency and failure rates
- Event stream that Braid ingests as durable timeline

### What UACH adds on top (consumed via Braid queries)

The metrics below are computed by UACH from Braid's timeline, not collected by UACH directly:

| metric | source | computation |
|---|---|---|
| **Reference recall** | Braid + synthetic probe | Plant N facts as `role: claim/pinned`, probe periodically, score recall against Braid record. |
| **Self-contradiction rate** | Braid timeline | Walk the timeline, run a Haiku judge over decision-vs-statement pairs. |
| **Decision consistency** | Braid `role: decision` lines | Curator audit pass; count subsequent turns that honor vs ignore each decision. |
| **Tokens-per-coherent-response (TPCR)** | AI-Spy tokens + Haiku judge | AI-Spy already counts tokens; UACH adds the coherence score. |
| **Time-to-first-tool-call** | AI-Spy tool events | Direct read from AI-Spy stream. |
| **Curator drop rate** | UACH curator output | Curator emits drop counts per pass; aggregate over time. |
| **Reference-walk depth** | UACH wire format `refs` field | Count `refs` lookups per turn from the canonical store. |
| **Pin honor rate** | UACH pinned lines + synthetic probe | Same probe machinery as reference recall, narrower scope. |

### Where metrics land

- AI-Spy raw events: Braid (already wired)
- UACH-derived scores: a JSONL augmentation of Braid (UACH writes through Braid's ingest API, doesn't maintain a separate log)
- Dashboards: existing SAI-Cursor-Validation Cursor Activity UX (already has the timeline view); UACH extends it with cognitive health rows.

### Alerts

- `cognitive_alert` and `cognitive_critical` events route through the existing AI-Spy event surface. Operators already watching AI-Spy see them in the same place — no new alert channel.
- These events also route through the SessionEnd report so they're visible at handoff time.

This is roughly half the implementation effort of building the parallel monitoring stack the previous draft assumed.

---

## 10g₁. Agent-to-process attribution — inside-out + outside-in

**The question:** when a process does something observable (file write, network call, model API request), how do we know which **agent** is responsible — by identity, not by guessing?

**The answer is two cooperating mechanisms:**

### Inside-out: lifecycle hooks emit signed attribution at known boundaries

Every cooperating runtime adds attribution hooks at known agent-action moments:

| boundary | hook event | what the hook emits |
|---|---|---|
| Session start | `SessionStart` | `{ts, principal, runtime, sid, role: "session_open"}` signed |
| Tool call (about to run) | `PreToolUse` | `{ts, principal, sid, tool, args_hash, role: "tool_intent"}` signed |
| Tool call (returned) | `PostToolUse` / `PostToolUseFailure` | `{ts, principal, sid, tool, result_hash, status, role: "tool_actual"}` signed |
| Subagent dispatch | `SubagentStart` | `{ts, principal, parent_sid, child_sid, subagent_type, role: "subagent_open"}` signed |
| Subagent return | `SubagentStop` | `{ts, principal, child_sid, result_summary, role: "subagent_close"}` signed |
| Session end | `SessionEnd` | `{ts, principal, sid, role: "session_close"}` signed |

Each hook line:
- Is signed by the principal's SigAuth key (provenance).
- Is emitted to Braid via WebSocket ingest (not polled, not buffered).
- Is **deterministic** for cooperating runtimes — the hook fires regardless of what the agent reports.
- Carries `args_hash` / `result_hash` (not full content) — the Braid timeline stays small; full content stays in the canonical store for cross-reference.

**This stream is exactly what Governor's ACTUAL side has been missing.** Governor's EXPECTED comes from the user's goal declaration and the agent's claims; ACTUAL has historically been reconstructed after the fact. With this hook stream, ACTUAL is **continuous, signed, and arrives in real time** — every tool the agent invokes is witnessed by the hook before the agent gets to report on it.

### Outside-in: AI-Spy catches what hooks miss

Hooks only fire when the runtime cooperates. For:
- Runtimes that don't expose hooks (some MCP servers, agent shells, custom integrations)
- Compromised agents that try to disable their own hooks
- Process-level activity below the agent's awareness (DNS lookups, ambient file reads)

…AI-Spy is the backstop. It observes from outside the runtime — process-level activity tagged with whatever heuristic attribution it can derive (pid → user → session → likely-agent).

### The pairing

| signal | source | trust |
|---|---|---|
| Strong (signed, deterministic) | Hook stream | High — cryptographic provenance |
| Weak (observational, heuristic) | AI-Spy | Medium — useful but defeasible |
| Both agree | merged | Highest |
| Hook says X, AI-Spy says Y | conflict | **Governor incident** — investigate |
| AI-Spy observes activity with no corresponding hook | suspicious | **Governor alert** — possible disabled hook or non-cooperating runtime |

The conflict and orphan cases are the most valuable signals. A cooperating runtime should produce a hook for everything AI-Spy sees and AI-Spy should see everything the hooks emit. Drift between them is a first-class Governor incident.

### Why this serves the five pillars

| pillar | how |
|---|---|
| **Trust** | Signed inside-out + observed outside-in. No agent can claim attribution it can't prove or evade attribution it doesn't want. |
| **Transparency** | Every agent action carries provenance into Braid. The timeline is the ground truth. |
| **Governance** | Governor gets a continuous, real-time ACTUAL feed without reconstruction. EXPECTED/ACTUAL pairing becomes automatic. |
| **Sustainability** | Hashes (not content) on the timeline keep Braid lean; canonical store carries the full lines for when detail is needed. |
| **Cooperative Intelligence** | Cross-runtime: any runtime that adds the attribution hooks contributes to the same Braid timeline. The Governor surface extends beyond Claude to whatever runtime cooperates. |

### What UACH builds vs consumes here

- **Builds**: the hook scripts (one per runtime) that emit the signed attribution lines and ship them to Braid.
- **Consumes**: Braid as the timeline; SigAuth for the keys; Governor's EXPECTED/ACTUAL model as the validation framework; AI-Spy as the outside-in backstop.

No new monitor. No new ledger. The hooks are the cheapest possible addition that closes the loop.

---

## 10g. The Claude Code Service Technician

**Problem:** Claude Code can become non-functional through misconfiguration (malformed settings.json), broken hooks, corrupted memory files, missing dependencies, or model API misconfiguration. When that happens, the user cannot use Claude to repair Claude.

**Solution:** A documented diagnostic-and-repair surface that **any** runtime can invoke — opencode with a local model, Codex, a bare Python script — to bring Claude Code back to a usable state.

**Artifacts:**
- **Skill:** `~/.claude/skills/claude-code-expert/SKILL.md` — encyclopedic reference to Claude Code's layout, settings schema, hook events, agent/skill conventions, and known failure modes. Other runtimes adapt the content; structure is portable.
- **Agent profile:** `~/.claude/agents/claude-code-service-technician.md` — narrow-deep specialist. Reads symptoms, walks the diagnostic decision tree, applies repairs from a fixed playbook. Pinned to Sonnet (repair needs reasoning, not just lookup).
- **Repair playbooks:** versioned recipes for common failure modes (settings.json parse error, hook command exit-code-1 loop, MCP server crashed, OOM kill of statusline).

The technician operates **read-write** on `~/.claude/` and its subdirs only. It cannot touch SELDER blocks, the canonical UACH store, or anything outside the Claude Code config surface. Scope is intentionally small to limit blast radius.

---

## 10h. Concepts pending research

These are captured as **load-bearing concepts** for the product but require investigation before becoming designed solutions. Each blocks its respective phase until the research lands.

### Vector-DB supplemental backup (disaster recovery)

**Concept:** the canonical store on filesystem is durable for normal failures (atomic rename, append-only, signed). For catastrophic loss (disk failure, corruption beyond rollback), a **supplemental content-addressable backup** runs alongside. ObjectBox / Qdrant / Chroma class — something that holds the lines indexed by signature, so recovery from a primary loss is a similarity-keyed restore, not a tape-tape full rebuild.

**Open:** which DB (footprint, license, sovereignty fit), backup cadence (per-checkin? batched?), restore semantics (full restore vs lazy fetch on demand?), trust posture for the secondary store (does it need its own signing?).

**Blocks:** Phase 1 store layout cannot finalize until the backup interface is at least sketched.

### Operator override paths

**Concept:** every UACH operation has an **operator override**. The operator can:
- Restore a line the curator dropped
- Force-unlock a block (already exists via SigAuth force_unlock pattern)
- Pin or un-pin without consensus
- Reclassify a line
- Pause / resume a session manually
- Issue a one-off JIT grant outside the phase plan

Every override writes an audit line with `principal: human:operator`, the reason, and a signature.

**Open:** what UX (CLI, web UI, slash command, all three?), how the operator's identity is bound (a desktop SigAuth key with a hardware token? a Keycloak login? both?), what's the audit visibility model (operator can see all overrides; can non-operators?).

**Blocks:** Phase 5 security baseline depends on this being designed.

### 3-SLM consensus Service Technician

**Concept:** the Service Technician (§10g) is not one agent — it's **three SLM agents** working in parallel on the same diagnosis, with **decisions reached by consensus**. Three independent diagnoses converging on the same repair is dramatically more trustworthy than one. Also addresses the "playbook rot" concern — three different models have different blind spots.

**Open:** which three models (different families ideal — e.g. Haiku + DeepSeek + Gemma — to avoid shared training data), what consensus algorithm (unanimous? 2-of-3? weighted by confidence?), how disagreement is surfaced (operator review? escalate?), what happens when all three are wrong (operator override path; see above).

**Blocks:** Phase 7 service technician hardening.

### Extension telemetry

**Concept:** AI-Spy tracks **agents**. UACH must additionally track **extensions themselves** — Governor's response times, Cursor Validation's slice pass/fail rates, Service Technician's diagnosis accuracy, the canonical store's read/write latency. Error rates and performance scores per extension area, streamed to the operator.

**Open:** what schema, where it lands (Braid? a separate telemetry channel? both?), what alert thresholds, how it's visualized for the operator (Cursor Activity dashboard extension? something separate?), what the bandwidth budget is (telemetry should not dominate the canonical store).

**Blocks:** Phase 6 health monitoring cannot fully land without this — AI-Spy alone tracks agents, not the extensions that depend on UACH.

### Input quality classifiers (slop filtering)

**Concept:** zero-trust validation at the store/airlock boundary. Every incoming line is scored by a small classifier surface before it can land in `local-compendium` (gateway products) or promote into BAMS (LSE). Slop never enters the canonical record.

**What gets classified:**
- **Empty / near-empty / whitespace-only** — trivial reject.
- **Token loops** — repeating phrase patterns indicate model stuck.
- **Generic platitudes** — "As an AI…", "I hope this helps…", "Let me know if…" — zero information, reject.
- **Verbatim system-prompt echo** — model parroting its own instructions back; reject.
- **Role mismatch** — line claims `role: decision` but content doesn't look like a decision; flag, route to `pending_review`.
- **Provenance mismatch** — claimed source doesn't match content; flag.

**Shared model surface with hallucination detection** — same Haiku-class judge (or 3-SLM consensus), different rubrics. The implementation overlaps; the rubrics are the differentiator.

**Open:** what classifier model footprint (single Haiku vs 3-SLM consensus), what latency budget per line (real-time at write vs batched at promotion), how false positives are surfaced (operator review queue?), where the rejected lines go (drop, quarantine, return to sender with reason).

**Blocks:** §9a airlock boundary cannot enforce zero-trust until the classifiers exist.

### Hallucination detection

**Concept:** distinct from context-staleness hallucination (which curation handles), the **single-turn fabrication** class — model invents a CLI flag, function name, file path, or date with no source — needs a separate detection surface. The pillars demand it (trust + transparency): if claims can be fabricated and pass through to Braid as ACTUAL, the validation chain is broken.

**Detection surface UACH can build cheaply:**
- **Verifiable claims** (CLI flags, function names, file paths) — check against the canonical store and the filesystem in real time. Cheapest catch.
- **Over-specific dates / numbers without citation** — pattern-matchable signature.
- **Self-contradiction across turns** — already a §10f metric; here it's directly diagnostic.
- **3-SLM consensus on the same claim** — the technician pattern (§10h) reapplied to claim review: three independent models judge "is this claim consistent with the evidence in the block?"; consensus wins.

**Existing research to start from** (not reinvent):

| approach | what it does | reference |
|---|---|---|
| **SelfCheckGPT** | same model, multiple samples, flag inconsistencies | [arXiv:2303.08896](https://arxiv.org/pdf/2303.08896) — note: fails when hallucinations are consistent across samples |
| **MetaQA / metamorphic relations** | outperforms SelfCheckGPT on precision/recall/F1 with statistically significant deltas | [arXiv:2502.15844](https://arxiv.org/pdf/2502.15844) |
| **Modified-RefChecker + Modified-SelfCheckGPT-H** | adds external knowledge to overcome SelfCheckGPT's internal-knowledge dependency | [arXiv:2503.01921](https://arxiv.org/pdf/2503.01921) |
| **FactSelfCheck / FactScore** | fact-level granularity vs sentence-level; ~35% factuality improvement vs 10% baseline | [arXiv:2503.17229](https://arxiv.org/pdf/2503.17229) |
| **TruLens** | open-source RAG groundedness + relevance scoring | TruLens project |
| **DeepEval / PolygraphLLM / Deepchecks AI** | production-grade open-source eval frameworks | DeepEval / others |

**Why UACH fits well with these:**
- The canonical store IS retrieved context → groundedness scoring (TruLens-style) applies directly.
- UACH's per-line `signature` + provenance enables fact-level checking (FactScore-style) at native granularity.
- The 3-SLM consensus pattern is a stronger SelfCheckGPT variant (different model families, not multiple samples of the same model — avoids the "consistent hallucination" failure mode).

**Open:** which detection methods make the Phase 6 cut, what latency budget per method (real-time vs background sweep), how detections route into Governor's EXPECTED/ACTUAL pipeline (a flagged claim becomes `state: refuted`?), how false-positive rate is bounded.

**Blocks:** none — runs in parallel with other phases. But informs the design of the Curator (§10b assembly rules) and the EXPECTED/ACTUAL state transitions (§10d).

---

**Industry context for the detection target:** 2025 leaderboard analysis shows top models cluster at 10–20% hallucination rates on general tasks; on grounded summarization with retrieval, 2025 top models reach 0.7–1.5% ([SQ Magazine LLM Hallucination Statistics 2026](https://sqmagazine.co.uk/llm-hallucination-statistics/)). UACH's grounded-by-design canonical store should aim for the lower band, not the higher.

---

## 11. Non-goals

- **Not** a replacement for SELDER. SELDER stays canonical for LSE decision/spec blocks.
- **Not** a real-time collaboration tool. Locks are exclusive; this is sequential handoff, not concurrent editing.
- **Not** cloud-replicated. Single host first. Cross-host comes via SigAuth + TALONS, not via UACH itself.
- **Not** automatic project detection. The user always confirms what they're working on at session start.

---

## 12. Phased delivery

| phase | deliverable | depends on |
|---|---|---|
| **0 (spec)** | this document, reviewed and approved | — |
| **1 (cold-start)** | canonical store layout, Project Orienteer profile, Claude `SessionStart` hook, "what are we working on?" flow | open questions §10 answered |
| **2 (continuation)** | `--continue`, `PreCompact`, `PostCompact`, `SessionEnd` hooks wired; sub-block swarm support | Phase 1 |
| **3 (cross-runtime)** | opencode adapter graduates from `selder-context-prune` to UACH; Codex adapter (if surface allows) | Phase 2 + Codex research |
| **4 (trust)** | SigAuth bridge for cross-host handoff | Phase 3 + TALONS bring-up |
| **5 (security baseline)** | SigAuth registration (reuses Fandangler trust root) + Keycloak realm + JIT ACL on the canonical store + integrity sweeps | Phase 1 store layout |
| **6 (cognitive health — wire to AI-Spy)** | Subscribe to AI-Spy event stream; ingest UACH-derived scores into Braid; extend Cursor Activity dashboard with cognitive rows | AI-Spy running, Braid ingest API stable |
| **7 (service technician)** | claude-code-expert skill, technician profile, repair playbooks | Phase 1 file layout knowledge — **already built** |
| **8 (Governor integration)** | UACH adopts Governor's EXPECTED/ACTUAL on the Claude track; UACH's `state: expected/confirmed` maps directly | Governor MVP stable |
| **9 (LSE-SELDER integration)** | follow-up spec — covers SELDER-governed blocks vs UACH per-session blocks, how artifacts cross between the two, sigauth boundary | deferred; different scope |
| **R1 (vector DB DR)** | research: which DB, backup cadence, restore semantics, trust posture | concept captured §10h |
| **R2 (operator override paths)** | research: UX surface, identity binding, audit visibility | concept captured §10h |
| **R3 (3-SLM consensus tech)** | research: model selection, consensus algorithm, disagreement handling | concept captured §10h |
| **R4 (extension telemetry)** | research: schema, channel, thresholds, visualization | concept captured §10h |
| **R5 (hallucination detection)** | research: method selection from existing literature (SelfCheckGPT family, FactScore, MetaQA, TruLens) + 3-SLM consensus adaptation | concept captured §10h |
| **R6 (input quality classifiers)** | research: classifier model footprint, rubric design, false-positive handling, rejected-line disposition | concept captured §10h |

---

## 13. Success criteria

- A user can quit Claude mid-task, launch opencode against the same `project_uuid`, and have the local model resume the conversation with full context (Phase 3).
- A fresh Claude session can produce a useful "what are we working on?" prompt in ≤ 2 s, listing the 10 most-recently-touched projects with enough detail for the user to pick one (Phase 1).
- Compaction never loses information that the user explicitly pinned. Curator runs catch ≥ 80 % of obvious noise (stale, dup, old-error inputs) without false-positive drops on signal lines (Phase 2).
- Parallel swarms write to disjoint sub-blocks without contention; merge into parent in ≤ 1 s for swarms of ≤ 8 agents (Phase 2).

---

## 14. References

- SELDER server: `/mnt/lightspeed-data/Lightspeed-Engine/MCP/selder-workflow-server/server.py`
- Current Claude hooks: `~/.claude/bin/selder-context-prune.py`, `~/.claude/bin/claude-statusline.py`, `~/.claude/bin/claude-stop-report.py`
- Current opencode plugin template: `~/.config/opencode/plugins/selder-context-prune/`
- Curator profile (built): `~/.claude/agents/context-curator.md`
- Curate skill (built): `~/.claude/skills/selder-context-curate/SKILL.md`
- claude-dcp (reference port): https://github.com/exploreborders/claude-dcp
- opencode-dynamic-context-pruning (reference): https://github.com/Opencode-DCP/opencode-dynamic-context-pruning
