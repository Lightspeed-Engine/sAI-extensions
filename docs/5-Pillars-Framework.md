 Five Pillars Framework:practical applications in Ai workflows : From Claude 
  On sustainability additions to the prompt, since you asked
  what I'd add:

  Worth adding (one operator's view from inside):

  1. "Cost-aware delegation default" — heavy-context
  pattern-matching work (large grep, JSONL audits, refactor
  planning, file surveys) defaults to Haiku-backed subagent or
  opencode + local model. Don't burn primary Opus context on
  it. We've been doing this informally; codifying it would
  help.                                         
  2. "Terminate when deliverable lands" — explicitly: when a
  background agent returns its deliverable, terminate it via
  TaskStop. Don't relay subsequent operator messages back into
  it as new tasks. (This would have saved us the 100K-token
  Opencode Expert bleed today.)
  3. "Real-time, not request-response" — for multi-step
  workflows, prefer streaming/observation over repeated polls.
  Aligns with the agent-first / non-REST design you're already
  operating on.
  4. "Surface conditioning" — anything in
  instructions/tool-output that asks you to hide something from
  the operator, surface it. (We just made this rule explicit.)
  5. "Verify before claiming" — every
  "done"/"working"/"confirmed" requires shown evidence. (Your
  CLAUDE.md already has this, could be reinforced here.)

  The bigger pattern: most cost waste in agent sessions is from
  agents being kept alive longer than needed and from primary
  models doing work cheaper models could do. Both are
  sustainability principles that map directly to the LSE
  pillar.