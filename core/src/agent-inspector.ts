export interface AgentInspectorSnapshot {
    label: string;
    path: string;
    kind?: 'file' | 'dir';
}

export interface AgentInspectorCommandOptions {
    providerLabel: string;
    snapshots?: AgentInspectorSnapshot[];
}

function snapshotBlock(snapshot: AgentInspectorSnapshot): string {
    const kind = snapshot.kind || 'file';
    const escapedPath = snapshot.path.replace(/(["\\$`])/g, '\\$1');
    if (kind === 'dir') {
        return `if [ -d "${escapedPath}" ]; then
  echo
  echo "----- ${snapshot.label}: ${escapedPath} -----"
  find "${escapedPath}" -maxdepth 2 -type f \\( -name '*.json' -o -name '*.toml' -o -name '*.yaml' -o -name '*.yml' -o -name '*.md' \\) -print 2>/dev/null | sort | while read -r FILE; do
    echo
    echo "----- $FILE -----"
    sed -n '1,180p' "$FILE" 2>/dev/null || true
  done
fi`;
    }
    return `if [ -f "${escapedPath}" ]; then
  echo
  echo "----- ${snapshot.label}: ${escapedPath} -----"
  sed -n '1,220p' "${escapedPath}" 2>/dev/null || true
fi`;
}

export function buildLiveAgentInspectorCommand(options: AgentInspectorCommandOptions): string {
    const providerLabel = options.providerLabel.replace(/"/g, '\\"');
    const snapshotCommands = (options.snapshots || []).map(snapshotBlock).join('\n');
    return `echo "== LightSpeed Live Agent Config Inspector: ${providerLabel} =="
echo "== matching agent processes =="
ps -eo pid,ppid,pgid,sid,etime,cmd | grep -Ei 'opencode|claude|gemini|codex|ollama' | grep -v grep || true

for PID in $(ps -eo pid=,cmd= | grep -Ei 'opencode|claude|gemini|codex|ollama' | grep -v grep | awk '{print $1}'); do
  PGID=$(ps -o pgid= -p "$PID" | tr -d ' ' || true)
  echo
  echo "===== PID $PID PGID \${PGID:-unknown} ====="
  echo "== process group =="
  if [ -n "$PGID" ]; then
    ps -eo pid,ppid,pgid,sid,etime,cmd | awk -v pgid="$PGID" '$3 == pgid'
  fi
  echo "== cmdline =="
  tr '\\0' ' ' < "/proc/$PID/cmdline" 2>/dev/null || true
  echo
  echo "== cwd =="
  readlink -f "/proc/$PID/cwd" 2>/dev/null || true
  echo "== env config hints =="
  tr '\\0' '\\n' < "/proc/$PID/environ" 2>/dev/null \\
    | sort \\
    | grep -Ei 'opencode|claude|gemini|codex|ollama|model|agent|profile|config|provider|anthropic|openai' || true
  echo "== open config-looking fds =="
  ls -l "/proc/$PID/fd" 2>/dev/null \\
    | grep -Ei 'opencode|claude|gemini|codex|ollama|config|agent|profile|json|toml|yaml|md' || true
done

echo
echo "== provider disk config snapshots (disk state, not guaranteed live-loaded state) =="
${snapshotCommands || 'echo "[none configured]"'}`;
}

export function buildAgentShellHistoryNotice(providerLabel: string): string {
    return [
        `Agent shell history is a shared ${providerLabel} property, but this MVP does not read user shell history.`,
        'Wire this only to an agent-owned shell/session history path or telemetry stream so human commands and agent commands stay decoupled.'
    ].join(' ');
}
