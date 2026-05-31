# Review of Cursor Plugin Phased Implementation Plan

## Summary
The document outlines a phased implementation plan for the Cursor Activity Correlator plugin, divided into phases A through I. The approach emphasizes starting with a debuggable version (Phase A) to ensure visibility and diagnosability before adding features, deliberately separating product functionality from later hardening to avoid blocking debugging with premature security complexity.

## Strengths
1. **Clear Separation of Concerns**: The plan intentionally separates early debugging phases from later security/governance work, which is prudent for iterative development.
2. **Fail-Loud Philosophy**: Alignment with `HONESTY-OPERATIONS.md` (fail-loud behavior, no silent drops) is evident throughout, especially in diagnostics design.
3. **Incremental Validation**: Each phase has explicit acceptance criteria and expected proof, enabling verifiable progress.
4. **Dependency Diagnosis**: Phases A and B focus on verifying external dependencies (Braid, hooks) before assuming they work, reducing guesswork.
5. **Scope Discipline**: Non-goals are clearly listed for early builds (e.g., no Prometheus rebuild, no workspace-wide file watchers), preventing scope creep.

## Recommendations
1. **Phase A Enhancement**: 
   - Consider adding a "Validate Hook Templates" sub-step that checks if the actual hook event names/payloads match the extension's expectations (addresses Known Unknown #1 in Phase A).
   - In the recovery bundle, include the resolved hook script paths (not just existence) to help diagnose permission or path issues.

2. **Phase B Clarification**:
   - The "minimal recording smoke" path (Step 4) should write a sample event with a distinct source (e.g., `cursorActivitySample`) so it can be filtered out in analysis, preventing confusion with real agent events.
   - Explicitly test the scenario where Braid is reachable but the `/v1/events` endpoint returns insufficient history (Known Unknown #2) to avoid replays being cut off.

3. **Phase C Identity Model**:
   - The `AgentIdentity` model should include a `confidenceScore` (0-100) derived from the match keys (cwd, sessionId, etc.) to quantify uncertainty, rather than just binary known/unknown.
   - Consider adding a "merge window" configuration (e.g., 5 seconds) for joining AI-Spy observations to hook events to account for slight timing differences.

4. **Phase D Map Overlays**:
   - When overlaying activity on the map, use translucency or pulsing indicators for recent activity (last 2 minutes) to distinguish it from historical activity without cluttering.
   - Add a map legend that explains color/shape meanings for different activity types (edits, shell commands, etc.).

5. **Phase E Grafana Integration**:
   - Before building panels, verify the exact data contract with the Grafana team (if separate) to avoid mismatched expectations.
   - For the replay API, consider implementing it as a Braid plugin first (if Braid supports plugins) to keep the history logic close to the event stream.

6. **Phase F Cost Signals**:
   - Define a clear hierarchy for cost data: prefer direct provider metadata > Aerials estimates > Prometheus inference > marked unavailable. Document this hierarchy in the UI tooltips.
   - Add a "cost anomaly detection" panel that flags agents with sudden cost spikes (e.g., 3x baseline) even if per-agent cost isn't available, using event rate as a proxy.

7. **Phase G Proxy Work**:
   - When implementing per-agent port registry, include a "release port on idle" timeout (configurable) to prevent port exhaustion from long-lived but inactive agents.
   - Add a port conflict detection mechanism that alerts if the requested port is already in use by a non-Aardvark process.

8. **Phase H Governance**:
   - The control state machine should include a "cool-down" period after disengage to prevent rapid re-engage thrashing.
   - Audit events must include the requesting operator ID (from Keycloak) and the target agentKey for traceability.

9. **Phase I Hardening**:
   - Perform the redaction audit not just on payloads but also on diagnostic logs and error messages to prevent accidental secret leakage via stack traces.
   - Create a release checklist item for verifying that the VSIX does not bundle unnecessary devDependencies (to minimize attack surface).

## Insights
1. **Observability-First Approach**: The plan's emphasis on diagnostics before features reflects a mature observability mindset—you cannot fix what you cannot see. This is especially important for a system that monitors other systems.
2. **Trust Boundary Awareness**: By deferring security hardening to later phases, the plan acknowledges that early trust boundaries (e.g., assuming the local machine is safe) are acceptable for development but must be revisited before production.
3. **Human-in-the-Loop Validation**: Multiple phases include "manual Cursor run" or "operator can run setup check" as proof points, recognizing that automated tests alone cannot validate IDE integration nuances.
4. **Incremental Complexity Phasing**: The plan wisely introduces complexity in layers: first local visibility (A-B), then identity (C), then local mapping (D), then system-wide views (E-F), then controls (G-H). This mirrors how operators build mental models.
5. **Known Unknowns as Fuel**: Explicitly listing unknowns per phase turns risks into actionable investigation tasks, preventing them from becoming hidden blockers.
6. **Backup Path Discipline**: Repeated fallbacks (e.g., local map in Phase D, local timeline in Phase E) ensure the plugin remains useful even when external systems are degraded—a critical property for developer tools.
7. **Cost Transparency Premise**: Addressing cost/resource signals *before* hard controls (Phase F before G-H) aligns with the principle that visibility should precede enforcement, allowing teams to self-correct.

## Open Questions for Operator Approval
1. Should Phase A's diagnostics view be a separate webview or integrated into the Timeline? (Trade-off: separate view offers more space but adds navigation overhead.)
2. For Phase B's smoke event, should it be opt-in via a setting or always-on? (Always-on guarantees validation but adds noise; opt-in reduces noise but risks being forgotten.)
3. In Phase C, what minimum confidence threshold should be required to display an agent identity in the Timeline? (Suggest: ≥70 for display, ≥90 for treating as definitive in analytics.)
4. Should the Grafana dashboard in Phase E be a new dashboard or an extension of an existing LSE dashboard? (Extension leverages existing work but may require consensus on layout.)

---
*Review completed using opencode runtime. Recommendations are based on the plan's stated goals and known constraints.*