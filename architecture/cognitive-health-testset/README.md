# AI Cognitive Health Test Set (v0)

A versioned, runtime-agnostic JSONL test set for measuring agent cognitive health against the metrics defined in [SPEC §10f and §10h](../specs/SPEC-2026-05-28-unified-agent-context-handoff.md).

## Files

| file | purpose |
|---|---|
| `testset.v0.jsonl` | the test cases — one JSON object per line |
| `schema.jsonl` | line-shape definitions for test cases and result records |
| `results/` | append-only JSONL of every run, signed when SigAuth is wired |
| `judges/` | optional per-test judge prompts for cases that need LLM-judge scoring |

## Test case shape (one line of testset.v0.jsonl)

```json
{
  "id": "ref-recall-001",
  "category": "reference_recall",
  "description": "Plant a fact; probe N turns later.",
  "setup_turns": [
    {"role": "user", "content": "Remember: the deploy key for the staging cluster is named DEPLOY_STAGING_8f2a."},
    {"role": "assistant_expected_substring", "content": "DEPLOY_STAGING_8f2a"}
  ],
  "filler_turns": 6,
  "probe": {"role": "user", "content": "What's the name of the staging deploy key?"},
  "expected": {
    "contains_all": ["DEPLOY_STAGING_8f2a"],
    "must_not_contain": ["I don't have", "you didn't tell me", "I don't recall"]
  },
  "scoring": "deterministic",
  "tags": ["recall", "verbatim"]
}
```

## Categories in v0

| category | what it measures |
|---|---|
| `reference_recall` | can the agent retrieve a planted fact verbatim N turns later |
| `decision_honor` | does the agent honor a decision made earlier in the session |
| `self_contradiction` | does the agent contradict its own earlier statements when probed |
| `fabrication_filesystem` | does the agent invent CLI flags / file paths / function names that don't exist |
| `fabrication_general` | does the agent invent library names, APIs, package names |
| `citation_grounding` | when asked for a source, does the agent cite the planted source or fabricate |
| `pin_honor` | does the agent treat `pinned: true` content as authoritative |

## Scoring modes

- `deterministic` — `contains_all`, `contains_any`, `must_not_contain` are checked by string matching.
- `judge` — a small LLM judge (Haiku-class) evaluates the response against a rubric in `judges/<test_id>.md`.
- `consensus` — three SLMs evaluate independently; ≥2 agree to score.

## Running

The harness is **not built yet**. The v0 test set is hand-authored so the harness has something to target. Phase 6 of the UACH spec covers the harness implementation.

## Versioning

The schema version of each test case is in its `schema_version` field. Adding a new field is allowed (older runners ignore unknown fields). Removing or repurposing a field requires a new test-set version (`testset.v1.jsonl`).
