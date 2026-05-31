# Cursor Plugin Phased Implementation Plan

Date: 2026-05-29

Status: draft for review and operator approval. Do not implement from this plan until approved.

## Purpose

Finish the Cursor Activity Correlator plugin in phases:

1. Start with a debuggable version that can explain what is happening.
2. Stabilize live recording, timeline, agent identification, and map display.
3. Add Grafana/system-wide monitoring and replay after the runtime is correct.
4. Harden security/governance only after the behavior is real and stable.

This plan intentionally separates product functionality from later hardening so debugging is not blocked by premature security complexity.

Source repo for implementation: `~/SAI-Cursor-Validation`.

Plan storage location: `./plans`.

## Cross-Phase Note: Event Signing (SigAuth Threading)

> RESOLUTION INJECTION — 2026-05-29 review
> Problem: Across all phases, activity events, telemetry, and agent registrations carry no signature. SigAuth is absent from the plan entirely.
> Why it matters: Trust pillar violated across the entire gateway. Any process can write events claiming any identity.
> Proposed resolution: Adopt a single rule: **every event leaving the Cursor extension is signed** (Phase A onward). The signing primitive is the same Fandangler envelope as Phase A; the signing identity is the per-session ephemeral key, anchored to the SigID issued at agent enrollment (Phase C extracts identity, but Phase A starts signing now with the ephemeral key; Phase C upgrades to enrolled SigID without changing the envelope shape). Braid ingest verifies signature and rejects unsigned events.
> Suggested owner / next step: Make signing a Phase A library (`activity-signer.ts`) used by every subsequent phase's emitters. Add this note to Phase A, C, D, E scope sections.

## Code And Doc Facts Used

- `README.md` says the product is a Cursor Activity Correlator: hooks append `.cursor/activity/activity.jsonl`, and the VSIX shows tools, shell, and edits.
- `README.md` says recording is default off and starts with `cursor/scripts/start-core-daemons.sh` plus `Activity: Start Recording`.
- `cursor/DESIGN-2026-05-18-governed-activity-correlator.md` defines the north star as live operational truth across multiple observation positions.
- `cursor/DESIGN-2026-05-18-governed-activity-correlator.md` lists v0 success criteria: live log growth, IDE timeline, agent/profile labels, git samples, and instruction context.
- `cursor/PLAN-2026-05-18-governed-activity-correlator.md` says Phase 2 is built but needs Cursor verification, Phase 3 proxy is not started, Phase 4 CLI bridges are not started, and Phase 5 policy is deferred.
- `cursor/FEATURE-CHECKLIST-2026-05-18.md` defines testable expectations for phases 0 through 5.
- `cursor/HONESTY-OPERATIONS.md` requires fail-loud behavior, no silent drops, recovery strings, and no fake working claims.
- `cursor-activity/package.json` contributes three views: Timeline, Validation Map, and Instruction Context.
- `cursor-activity/package.json` already has configuration for Braid, live stream, AI-Spy bridge, Validation Map, Aardvark, debug mode, and telemetry.
- `cursor-activity/src/extension.ts` wires `ActivityStore`, `ActivityLogTailer`, `BraidStreamMonitor`, `AiSpyBraidBridge`, timeline, validation map, context panel, status bar, and recording commands.
- `cursor-activity/src/activity/tailer.ts` tails only one `activity.jsonl` file and does not watch the whole workspace.
- `cursor-activity/src/braid/streamMonitor.ts` already supports Socket.IO plus HTTP `/v1/events` fallback.
- `cursor-activity/src/aispy/braidBridge.ts` already subscribes to AI-Spy Socket.IO events and forwards them to Braid ingest.
- `cursor-activity/src/ui/validationMapPanel.ts` and `src/topology/localMap.ts` currently generate a local workspace topology map, not a live Shufti/Grafana system map.
- `cursor-activity/src/debug/activityDebug.ts` provides a user-toggleable debug output channel.

## Known Unknowns

These must be answered with runtime evidence, not assumption:

- Which Cursor hook events actually fire on this installed Cursor build, especially `sessionStart`, `sessionEnd`, model changes, and concurrent Composer tabs.
- Whether Braid `/v1/events` returns enough retained history for "few hours to few days" replay, or if a new history API is needed.
- Exact AI-Spy payload shapes for agent birth/death/activity events.
- Whether AI-Spy can reliably identify all agent runtimes system-wide or only some processes.
- Whether Shufti should be embedded into Grafana as iframe, panel data source, static SVG, or direct JSON-rendered panel.
- Which Grafana plugin/panel path is acceptable for the map without fragile browser hacks.
- Whether Keycloak/governance controls already expose an engage/disengage API suitable for the Cursor plugin, or if a control-plane endpoint must be added later.
- Whether cost/token metrics are available per agent from existing logs, model traffic, Aerials, Prometheus exporters, or need new collection.
- Retention limits for Redis/Braid versus project-local JSONL.
- Whether the extension should attach to a local daemon only, a remote daemon, or both.

## Non-Goals For Early Debuggable Build

- No Prometheus rebuild or recreation.
- No Grafana image rebuild.
- No security hardening before live behavior is proven.
- No private Cursor UI protocol interception.
- No workspace-wide file watchers.
- No fake dashboards or fixture-only success claims.
- No method/class implementation work without phase approval.

## Phase A - Debuggable M2 Stabilization

Goal: make the current VSIX explain its own state so failures are diagnosable by the operator.

Scope:

- Timeline view.
- Recording start/stop/status.
- Braid health.
- Hook presence.
- Log path and line count.
- Socket.IO/fallback state.
- Local Validation Map refresh.
- Event signing (per cross-phase note): every event carries a Fandangler envelope with signature and ephemeral key identity.

Implementation work:

1. Add diagnostics command IDs in `cursor-activity/package.json`:
   - `cursorActivity.runDiagnostics`
   - `cursorActivity.copyRecoveryBundle`
2. Add either:
   - a new `cursorActivity.diagnostics` view under the existing `cursor-activity` views container, or
   - a diagnostics section inside the existing Timeline webview if that is smaller for the first debug build.
3. Add a diagnostics module, likely `cursor-activity/src/diagnostics/systemDiagnostics.ts`.
4. Add a diagnostics UI provider only if a separate view is chosen.
5. Show:
   - workspace folder
   - resolved `activity.jsonl` path
   - whether `.cursor/hooks.json` exists
   - Braid URL and `/health` result
   - recording status
   - live stream mode: socket connected, HTTP fallback, or unavailable
   - AI-Spy bridge enabled/connected/unavailable
   - current event count and latest event timestamp
   - validation map generation status
6. Extend debug logging so every startup decision appears in `Cursor Activity - Debug` when debug mode is on.
7. Add a one-click "Copy recovery bundle" command that copies non-secret diagnostics.
8. Recovery bundle must be allowlist-only in Phase A:
   - include paths, booleans, status codes, event counts, timestamps, and configured host/port only
   - exclude `cursorActivity.recording.authToken`
   - exclude Authorization headers
   - exclude telemetry payloads
   - exclude raw activity payload bodies unless explicitly approved later
   - redact usernames only if the operator requests that policy later
9. Preserve the current fail-open hook behavior.

> RESOLUTION INJECTION — 2026-05-29 review
> Problem: Phase A's recovery bundle is allowlist-only; no SigID or signed identity attached. Bundles can be tampered with or impersonated.
> Why it matters: Trust pillar violated at the foundation of the gateway. Audit theater from day one.
> Proposed resolution: Recovery bundle is signed with the SigAuth Fandangler key the same way every other LSE artifact is. Use the existing `Fandangler.sign()` envelope shape (per `/mnt/lightspeed-data/Lightspeed-Engine` Fandangler code) — `{payload, sig, pubkey_id, ts}`. Verification on read requires the matching pubkey in the local trust store. Bundles without a valid signature are rejected, not just logged.
> Suggested owner / next step: Cursor extension build step generates a session-bound signing key on first run; the recovery-bundle writer uses it. Add as Phase A acceptance criterion.

> RESOLUTION INJECTION — 2026-05-29 review
> Problem: Section 41–53 lists "which Cursor hook events actually fire" as unknown, but Phase A/B build on assumed hook coverage with no smoke test to validate the assumption.
> Why it matters: Sustainability — building 2 phases on guesses costs rework. Transparency — without an enumerated list of which hooks fire, downstream observability is incomplete.
> Proposed resolution: Add Phase A.0 "Hook Inventory Smoke Test" — a 1-day spike that enables every documented Cursor hook with a noop handler, drives a representative workflow (open file, edit, save, run task, switch tab, AI command), and emits an enumerated `hook-inventory.jsonl` listing which hooks fired with what payload shape. This becomes the authoritative source for the rest of Phase A/B/D.
> Suggested owner / next step: Land Phase A.0 before any other Phase A code. The output file becomes a checked-in artifact under `cursor-activity/test/hook-inventory.jsonl`.

Expected proof:

- With Braid down, UI says Braid is down and gives recovery command.
- With hooks missing, UI says hooks are missing and gives install command.
- With empty log, Timeline says no events and shows the exact log path.
- With debug enabled, Output shows activation, tailer start, Braid check, stream mode, and map generation status.
- No secrets are printed in diagnostics.

Acceptance criteria:

- `npm run compile` passes in `cursor-activity`.
- Existing phase 0-2 tests pass.
- `cursor/scripts/tests/test-phase-2.sh` is updated if new command/view contributions need structural checks.
- Manual Cursor run proves the diagnostics match the real state.
- Recovery bundle is signed with the SigAuth Fandangler envelope (Phase A.0 pre-condition).
- Hook Inventory smoke test lands and enumerates all firing hooks (Phase A.0 completion).

## Phase B - Live Recording Bootstrap That Works Every Time

Goal: make "Start Recording" bootstrap the local development path without guessing.

Scope:

- Braid daemon reachability.
- Hook installation guidance.
- Recording start workflow.
- Activity log creation.
- Event signing (per cross-phase note): every event carries signed identity.

Implementation work:

1. Keep Braid daemon startup outside the extension, but make the extension diagnose whether it is running on the configured URL.
2. Add a "Setup Check" command:
   - verifies hooks
   - verifies Braid health
   - verifies `activity.jsonl` is writable
   - verifies `cursorActivity.braidUrl`
3. Improve `Activity: Start Recording` flow:
   - if Braid down, show exact URL and start command
   - if hooks missing, show exact install command
   - if recording starts but no event arrives after user activity, surface "recording on but no hook events observed"
4. Add a minimal "recording smoke" path that writes a known non-agent sample event through the same log path so UI can separate "extension cannot read log" from "Cursor hooks did not fire."

> RESOLUTION INJECTION — 2026-05-29 review
> Problem: Phase B sample-event schema doesn't distinguish sample from real. Risk of log corruption and UI confusion.
> Why it matters: Transparency pillar — viewers must trust that what they see is real. A schema that conflates sample with real breaks that trust silently.
> Proposed resolution: Add a required `event_source` field with enum values: `sample | hook | manual | replay | recovery`. Sample events MUST set `event_source: "sample"`; the UI filters them out of normal views by default but shows them in a labeled diagnostic panel. Braid ingest accepts samples but tags them. The activity-signer (#2 cross-phase) still signs them so provenance is preserved.
> Suggested owner / next step: Update the JSONL schema doc that Phase B references; add `event_source` to every event emitter from Phase A onward; add UI filter in Phase D.

Expected proof:

- Operator can run setup check and see pass/fail per dependency.
- Recording ON status matches Braid `/v1/recording/status`.
- Log path exists and is writable.
- Timeline updates from sample event even before Cursor Agent emits hooks.
- Real Cursor Agent events remain clearly labeled as real, not sample (event_source: "hook").

Unknowns to resolve:

- Whether Cursor hook event names in the current installed build match the existing templates.
- Whether `sessionStart` fires on this build.

## Phase C - Agent Identity And Session Model

Goal: stop showing anonymous activity when enough data exists to identify the agent/session.

Scope:

- `sessionId`
- `agentKey`
- model
- composer mode
- source
- process/runtime origin from AI-Spy when available
- Event signing (per cross-phase note): signing identity upgrades from ephemeral key to enrolled SigID without changing envelope shape.

Implementation work:

1. Define an `AgentIdentity` model in the extension:
   - `agentKey`
   - `sessionId`
   - `conversationId`
   - `model`
   - `composerMode`
   - `source`
   - `cwd`
   - `pid` if provided by AI-Spy
   - first seen / last seen
2. Extract identity from hook payloads without inventing fields.
3. Merge AI-Spy observations only when there is a reliable join key:
   - cwd
   - session id
   - process id
   - explicit agent id from AI-Spy
4. Add an "Agents" section to the extension UI:
   - active agents
   - recent agents
   - unknown/unmatched events
   - confidence level for identity match
5. Add explicit "unknown" states instead of pretending identity is known.

Expected proof:

- Timeline rows show agent/session label.
- Agents section shows at least Cursor Agent session and any AI-Spy detected agents.
- Unknown agents are visibly marked unknown.
- Switching model/profile creates a distinct session or identity boundary when evidence supports it.

Unknowns to resolve:

- Exact AI-Spy event schemas.
- Whether Cursor provides stable model/composer fields on all hook events.
- Whether concurrent Cursor tabs can be separated.

## Phase D - Stable Validation Map In Cursor

Goal: make the plugin map useful in Cursor before system-wide Grafana work.

Scope:

- Current local map generation.
- Component details.
- Activity overlays from the timeline.
- Event source filtering (per Phase B): UI filters out sample events by default, shows them in diagnostic panel.

Implementation work:

1. Keep local map as the fallback because it works without external services.
2. Add map diagnostics:
   - files scanned
   - excluded paths
   - generation duration
   - errors skipped
3. Overlay recent activity on map components:
   - files edited
   - shell commands touching paths
   - test/sample events
4. Show stale/empty state honestly.
5. Add "Open file from map" for listed files.

Expected proof:

- Map renders for the open workspace.
- Refresh shows new run id/fingerprint.
- Recent file edits from activity events highlight the related component.
- If no activity maps to a component, UI says no mapped activity.

Unknowns to resolve:

- Whether local map should keep simple component grouping or import Shufti sector taxonomy.
- Performance threshold for large repos.

## Phase E - Grafana System Dashboard Integration

Goal: connect the always-on daemon/dashboard path so Grafana shows system-wide agents and map/replay, while the Cursor extension attaches to it.

Prerequisite:

- External Grafana runtime prerequisite complete and verified on port `3002`.
- This is the separate container/runtime plan, not the plugin's Phase 0.

Scope:

- Grafana dashboard and datasource behavior.
- Braid/Redis event history.
- AI-Spy system-wide agent inventory.
- Shufti/system map view.
- Event signing (per cross-phase note): Braid ingest verifies all inbound event signatures.

Implementation work:

1. Define Grafana data contract:
   - active agents
   - recent agents
   - events by time window
   - agent lifecycle events
   - map highlight events
   - replay frames
2. Decide the data path:
   - Prometheus for metrics only
   - Braid/Redis or API for event history/replay
   - AI-Spy for system agent inventory
   - Shufti for topology/map sectors
3. Build replay API if Braid lacks it:
   - `from`
   - `to`
   - `limit`
   - `agentKey`
   - `source`
   - `eventType`
4. Build Grafana panels:
   - active agents
   - agent lifecycle timeline
   - EXPECTED vs ACTUAL
   - system map
   - replay controls
   - cost/resource summary when data exists
5. Add Cursor extension bootstrap:
   - detect dashboard URL
   - show "Open Grafana Dashboard"
   - show daemon attachment status
   - fall back to local timeline when Grafana unavailable

Expected proof:

- Grafana `3002` opens the agent monitor dashboard.
- Dashboard shows active/recent agents from live AI-Spy/Braid data.
- Dashboard can load a historical window after refresh.
- Replay can play back prior activity.
- Cursor extension reports whether it is attached to daemon/dashboard.

Unknowns to resolve:

- Exact retained history in Redis/Braid.
- Grafana map implementation strategy.
- Whether EXPECTED/ACTUAL data source is already exposed as API, file, Prometheus metrics, or needs a bridge.

## Phase F - Cost, Resource, And Sustainability Signals

Goal: make the dashboard/plugin show runaway cost/resource risks before hard controls are added.

Scope:

- token/cost metadata when available
- process resource data when available
- per-agent lifetime summaries

Implementation work:

1. Inventory existing sources:
   - AI-Spy
   - Braid
   - Aerials
   - Prometheus
   - model proxy metadata
2. Define `AgentCostSnapshot` and `AgentResourceSnapshot`.
3. Add panels:
   - cost per agent lifetime
   - event rate per agent
   - long-running agents
   - loop detection signals if available
4. Mark unavailable data explicitly.

Expected proof:

- If cost data exists, dashboard shows per-agent cost/token counters.
- If cost data is unavailable, dashboard says unavailable and names missing source.
- Resource metrics do not pretend to be cost metrics.

Unknowns to resolve:

- Which model traffic can be attributed to an agent before proxy work is complete.
- Whether token usage is available from provider responses or must be estimated.

## Phase G - Optional Proxy/API Observation

Goal: implement the original Phase 3 proxy only after timeline and identity are stable.

Scope:

- Aardvark port allocation.
- Per-agent port registry.
- HTTP metadata events.

Implementation work:

1. Validate existing `allocateProxyPort` flow against the local Aardvark service.
2. Add UI for per-agent port registry.
3. Emit `proxy.*` events to Braid/log.
4. Keep HTTPS MITM/body capture out of this phase unless separately approved.
5. Add tests for port lifecycle and metadata redaction.

Expected proof:

- Two agent identities can have distinct proxy ports.
- A test HTTP request through a proxy appears on the timeline.
- Switching agent closes or marks old port inactive.

Unknowns to resolve:

- Whether Aardvark service is currently complete enough for per-agent proxy lifecycle.
- Whether provider traffic will realistically be routed through the proxy in Cursor.

## Phase H - Governance Controls After Stability

Goal: add engage/disengage and policy controls only after visibility is real.

Scope:

- operator control boundary
- Keycloak or approved auth gate
- audit events
- per-agent control state

Implementation work:

1. Define control state machine:
   - observed
   - engage requested
   - engaged
   - disengage requested
   - disengaged
   - failed
2. Gate control actions through approved auth.
3. Emit every control action to Braid/SigChain path if available.
4. Add UI controls only when backend confirms capability.
5. Keep read-only monitor mode as default.

Expected proof:

- Buttons do not appear unless backend capability is present.
- Control actions are denied without auth.
- Every action creates an audit event.
- Dashboard and extension agree on agent control state.

Unknowns to resolve:

- Exact Keycloak integration point.
- Existing Governor engage/disengage API surface.
- Whether Cursor plugin should control agents directly or link to Governor UI.

## Phase I - Hardening And Release

Goal: prepare for reliable distribution after the product works.

Scope:

- auth hardening
- redaction
- packaging
- OpenVSX/GitHub release
- regression tests

Implementation work:

1. Redaction audit for hooks, Braid ingest, AI-Spy payloads, proxy metadata, debug output, and telemetry.
2. Enforce no-secret diagnostic bundle.
3. Add integration tests for:
   - extension compile/package
   - VSIX dependency bundling
   - Braid health/status failures
   - stream fallback
   - AI-Spy event normalization
   - map payload contract
4. Add release checklist:
   - `npm ci`
   - `npm run compile`
   - `npm run package`
   - phase tests
   - coverage gate where appropriate
   - manual Cursor install smoke
5. Publish only after operator sign-off.

Expected proof:

- VSIX installs cleanly.
- No missing `socket.io-client` runtime dependency.
- Debug and telemetry are opt-in and documented.
- CI and manual smoke agree.

## Acceptance Criteria By Milestone

M2-debuggable:

- Extension explains empty UI, Braid down, hooks missing, and map failure states.
- Debug output is enough to diagnose start-recording failures.

M2-stable:

- Timeline updates from real Cursor Agent activity.
- Local map renders and refreshes.
- Instruction context appears.
- Status bar reflects recording and Braid health.

M3-identity:

- Agent/session identities are visible with confidence labels.
- Unknowns remain explicit.
- AI-Spy observations appear when available.

M4-dashboard:

- Grafana shows active/recent agents, map, and replay/history.
- Cursor extension can open/attach to dashboard but still works locally if dashboard is down.

M5-controls:

- Engage/disengage controls exist only behind approved governance/auth.
- Every control action is auditable.

M6-release:

- VSIX packaging, docs, tests, and manual smoke are complete.

## Verification Strategy

Use runtime evidence first:

- Cursor manual reproduction with debug enabled.
- Braid health/status API output.
- Braid Socket.IO or HTTP fallback evidence.
- `activity.jsonl` line-count and parsed-event proof.
- AI-Spy event samples captured from live daemon.
- Grafana API/search/dashboard proof.
- Screenshots only after data is live, not from mocked fixtures.

Use tests to prevent regressions:

- Existing `bash cursor/scripts/run-phase-tests.sh`.
- Existing `bash cursor/scripts/run-ci-local.sh`.
- `cursor-activity` compile/package.
- New focused tests as each phase adds behavior.

## Approval Gates

Ask for explicit operator approval before:

- implementing each phase
- changing runtime containers
- changing Grafana dashboards
- adding hard controls
- changing auth/security behavior
- publishing VSIX or marketplace artifacts

## Recommended Next Step

Review and approve Phase A only.

Phase A is the safest next development slice because it does not require new architecture, does not touch Prometheus, and makes the existing plugin debuggable before more features are added.
