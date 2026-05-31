export interface SpawnTarget {
    executable: string;
    args: string[];
}

export interface TmuxLaunchOptions {
    sessionName: string;
    cwd?: string;
    command: string;
    attach?: boolean;
}

export interface ClaudeStreamEvent {
    type: string;
    raw: string;
}

const CLAUDE_EVENT_TYPES = new Set(['tool_use', 'tool_result', 'text', 'result', 'assistant', 'user']);
const SHELL_OP_PATTERN = /[;&|`$<>()]/;
const ANSI_PATTERN = /\x1b\[[^a-zA-Z]*[a-zA-Z]/g;

function stripAnsi(s: string): string {
    return s.replace(ANSI_PATTERN, '');
}

/**
 * Decides whether to spawn a command directly or via bash -c.
 * Direct spawn avoids shell interference with Claude's PTY handling.
 */
export function resolveSpawnTarget(command: string): SpawnTarget {
    if (SHELL_OP_PATTERN.test(command)) {
        return { executable: '/bin/bash', args: ['-c', command] };
    }
    const parts = command.trim().split(/\s+/).filter(Boolean);
    return { executable: parts[0] ?? '', args: parts.slice(1) };
}

/**
 * Parses a single output line as a Claude streaming JSON event.
 * Returns null if the line is not a recognised Claude event.
 */
export function parseClaudeStreamEvent(line: string): ClaudeStreamEvent | null {
    const trimmed = stripAnsi(line).trim();
    if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) {
        return null;
    }
    try {
        const event = JSON.parse(trimmed) as Record<string, unknown>;
        const t = event['type'];
        if (typeof t === 'string' && CLAUDE_EVENT_TYPES.has(t)) {
            return { type: t, raw: trimmed };
        }
    } catch (_) { /* not valid JSON */ }
    return null;
}

/**
 * Extracts all Claude streaming JSON events from a PTY data chunk.
 */
export function extractClaudeEvents(chunk: string): ClaudeStreamEvent[] {
    const events: ClaudeStreamEvent[] = [];
    for (const line of chunk.split('\n')) {
        const event = parseClaudeStreamEvent(line);
        if (event) {
            events.push(event);
        }
    }
    return events;
}

export interface RuntimeSettings {
    executable: string;
    args: string;
    cwd: string;
    governanceProfile: string;
    preLaunchHook: string;
    postLaunchHook: string;
    verboseLogging: boolean;
}

export function composeBaseCommand(settings: RuntimeSettings, fallbackExecutable: string): string {
    const executable = settings.executable.trim() || fallbackExecutable;
    const args = settings.args.trim();
    return args ? `${executable} ${args}` : executable;
}

export function composeContinueCommand(settings: RuntimeSettings, fallbackExecutable: string): string {
    const command = composeBaseCommand(settings, fallbackExecutable);
    return commandHasFlag(command, '--continue') ? command : `${command} --continue`;
}

function commandHasFlag(command: string, flag: string): boolean {
    return command.split(/\s+/).includes(flag);
}

export function shellQuote(value: string): string {
    return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

export function sanitizeTmuxSessionName(value: string): string {
    return String(value || 'sai-agent')
        .replace(/[^A-Za-z0-9_.-]/g, '-')
        .slice(0, 80) || 'sai-agent';
}

export function buildTmuxLaunchCommand(options: TmuxLaunchOptions): string {
    const sessionName = sanitizeTmuxSessionName(options.sessionName);
    const parts = [
        'tmux',
        'new-session',
        options.attach === false ? '-d' : '-A',
        '-s',
        shellQuote(sessionName)
    ];
    if (options.cwd && options.cwd.trim()) {
        parts.push('-c', shellQuote(options.cwd.trim()));
    }
    parts.push(shellQuote(options.command));
    return parts.join(' ');
}

export function wrapWithHooks(command: string, settings: RuntimeSettings): string {
    return [
        settings.preLaunchHook.trim(),
        command,
        settings.postLaunchHook.trim()
    ].filter(Boolean).join(' && ');
}

export function buildVersionCommand(settings: RuntimeSettings, fallbackExecutable: string): string {
    return wrapWithHooks(`${composeBaseCommand(settings, fallbackExecutable)} --version`, settings);
}

export function buildDoctorCommand(settings: RuntimeSettings, fallbackExecutable: string): string {
    return wrapWithHooks(`${composeBaseCommand(settings, fallbackExecutable)} doctor`, settings);
}

export function buildHelpCommand(settings: RuntimeSettings, fallbackExecutable: string): string {
    return wrapWithHooks(`${composeBaseCommand(settings, fallbackExecutable)} --help`, settings);
}

export function buildExpectedNarrative(command: string, profile: string, mode: 'managed' | 'interactive'): string {
    return [
        `[mode] ${mode}`,
        `[profile] ${profile || 'default'}`,
        `$ ${command}`
    ].join('\r\n') + '\r\n';
}

export function buildExpectedSummary(
    settings: RuntimeSettings,
    fallbackExecutable: string,
    lastCommand?: string,
    activeAction?: string
): string {
    const command = lastCommand || composeBaseCommand(settings, fallbackExecutable);
    return [
        `provider: Claude Code`,
        `profile: ${settings.governanceProfile || 'default'}`,
        `working-directory: ${settings.cwd || '[host default]'}`,
        `pre-hook: ${settings.preLaunchHook || '[none]'}`,
        `post-hook: ${settings.postLaunchHook || '[none]'}`,
        `active-action: ${activeAction || '[idle]'}`,
        ``,
        `$ ${command}`
    ].join('\n');
}
