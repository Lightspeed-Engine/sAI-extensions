# LightSpeed SAI Extensions: Product Metadata

Date: 2026-05-01
Status: Working product notes for later open-source cleanup and publishing

## Portfolio Summary

`sai-extensions/` is a monorepo containing three separate VS Code-compatible extensions:

- `claude-code`
- `gemini-code`
- `opencode-runtime`

Each extension is intended to be independent. The product direction is:

- one extension per runtime
- no merged multi-runtime extension
- no shared release dependency between Claude, Gemini, and OpenCode surfaces

## Current Product Position

The most advanced implementation is `claude-code`.

Current practical positioning:

- dedicated manager UI for a terminal-based coding runtime
- explicit session controls
- runtime-specific diagnostics
- governance-ready hook/profile fields
- terminal-backed session launch
- structured event/log surface

Honest current maturity:

- `claude-code` is the reference implementation
- `gemini-code` and `opencode-runtime` are sibling templates, not feature-parity products yet

## Current Claude Code State

Implemented now in `claude-code`:

- `Start Session`
- `End Session`
- `Kill Claude`
- `Version`
- `Doctor`
- `Help`
- pre/post hook controls
- export buttons for workspace, console, events, and combined output
- `Session` and `Config` tabs
- workspace surface tabs
- `--continue` added automatically for interactive Claude start
- effective cwd follows the active IDE workspace when manual cwd is blank
- embedded terminal keyboard input is gated behind explicit `Attach Keyboard`

Known unstable areas:

- interactive PTY rendering is still messy
- trust-folder / permission prompts can still derail session startup
- keyboard/focus behavior still needs hard proof in the host editor
- workspace panes are mostly placeholders today
- auth/status model is not complete
- context-window monitoring is not implemented

## Product Direction

Preferred design model:

- the extension follows the IDE workspace by default
- Claude inherits the active IDE workspace/folder as its default context
- manual `Working Directory` remains an override, not the primary model
- the top workspace surface summarizes useful state rather than duplicating the IDE explorer

Non-preferred direction:

- a second full file explorer inside the plugin
- a plugin-owned workspace model that competes with the host IDE

## Workspace Surface Direction

Good candidates for the top workspace area:

- active IDE workspace summary
- workspace roots/directories
- plan
- todo
- diff summary
- docs/reference notes

Secondary candidate source:

- selected summaries from `~/.claude`

Useful `~/.claude` surfaces should be directory-based summaries, not a raw tree dump. Examples:

- `projects`
- `memories`
- recent session artifacts

## Auth Direction

Preferred auth model:

- the runtime CLI owns authentication
- the extension detects and reports auth state
- the extension does not own secrets entry/storage in MVP

Recommended future auth/status surface:

- CLI installed or missing
- authenticated or not
- auth mode if detectable:
  - subscription/login
  - API key
  - unknown

## Context Pressure Direction

Desired later feature:

- context-window monitoring with a visible pressure bar
- color progression:
  - green
  - yellow
  - orange
  - red

Important constraint:

- if the metric is approximate, label it as an estimate

## Rich Output Direction

Current judgment:

- the live Claude session should stay terminal-native
- the event stream and workspace surfaces should be structured and readable
- avoid trying to fully re-render complex terminal UI into custom HTML until the PTY/session strategy is stable

## Recommended Development Order

1. Stabilize the live Claude session surface
2. Fix trust/directory prompt behavior deterministically
3. Replace placeholder workspace panes with real directory-backed summaries
4. Add auth/status and context-pressure signals
5. Clone the proven pattern into other runtimes

## Open Source Positioning

Recommended honest description:

`LightSpeed SAI Extensions are separate VS Code-compatible control panels for Claude Code, Gemini Code, and OpenCode, designed to standardize how each CLI agent is launched, observed, and governed without coupling the runtimes together.`

Recommended publishing truth:

- publish `claude-code` as the lead package first
- describe `gemini-code` and `opencode-runtime` as related sibling extensions
- do not overclaim parity or stability that does not exist yet

## Immediate Next Work For Claude Code

- PTY/terminal strategy hardening or replacement
- trust-prompt detection and clearer session state
- explicit input/focus safety validation
- real workspace directory summaries
- better auth/status reporting

