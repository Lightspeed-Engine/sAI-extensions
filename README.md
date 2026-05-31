# SAI Extensions

A suite of governance extensions for AI coding runtimes — Claude Code, Codex,
OpenCode, and Cursor — that give operators visible, evidence-backed control
over what their AI assistants are instructed to do and what they actually do.

Each extension follows the same architectural pattern: declare the agent's
**operating contract** (EXPECTED), then correlate it against the agent's
**observable runtime** (ACTUAL) via the local Braid evidence bridge.

## Extensions

| Repository | Runtime | Description |
|-----------|---------|-------------|
| [SAI-Claude-Governor](https://github.com/Lightspeed-Engine/sAI-Claude-Governance) | Claude Code CLI | Governance, hook orchestration, checkpoint-driven evidence collection |
| [SAI-Codex-Governor](https://github.com/Lightspeed-Engine/sAI-Codex-Governance) | OpenAI Codex CLI | Manifest-driven webview governance |
| [SAI-OpenCode-GV](https://github.com/Lightspeed-Engine/OpenCode-Validation-and-Governance-) | OpenCode terminal runtime | Runtime governance and terminal streaming |
| [SAI-Cursor-Validation](https://github.com/Lightspeed-Engine/SAI-Cursor-Validation) | Cursor IDE | Activity correlator with AI-Spy bridge for action evidence |

The per-extension repositories are maintained independently and have their
own CI, release cadence, and issue trackers. This monorepo holds the shared
contract library, architecture specs, plans, and cross-extension tooling.

## Shared assets in this repository

- `core/` — shared `@sai/core` library (contract types, agent panel template,
  command logic, voice bridge, terminal helpers) consumed by all extensions
- `architecture/` — design documents, specifications, the cognitive-health
  test set
- `docs/` — operator-facing documentation (the Five Pillars framework, Braid
  technical spec, hook reference)
- `plans/` — implementation plans, the Lens module design (DEC/SPEC/IMPL),
  repo topology and CD setup notes
- `scripts/` — shared build helpers (e.g. `pull-core.sh`)
- `.github/workflows/` — shared CI workflows including activity correlator
  validation and publish automation
- `PRODUCT-METADATA.md` — product surface declaration

## Design pillars

These extensions are gateway products for the broader Lightspeed Engine.
They embody the five LSE pillars:

1. **Trust** — every claim an agent makes is signed and verifiable
2. **Transparency** — instructions, tools, and behavior are visible to the operator
3. **Governance** — operators control which policies the agent operates under
4. **Sustainability** — right-sized inference, no waste compute
5. **Cooperative intelligence** — human and AI coordinating, not delegating

See `docs/5-Pillars-Framework.md` for the full framing.

## Status

This is the initial public baseline. Each extension is functional in its own
repository; the suite-wide contract library and shared specifications live here.
Monitoring artifacts (Grafana dashboards, Prometheus scrape configuration)
will ship in a follow-up commit.

## License

MIT — see [LICENSE](./LICENSE).
