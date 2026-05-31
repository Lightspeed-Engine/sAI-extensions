import * as net from 'net';
import * as fs from 'fs';

export interface VoiceBridgeRequest {
    id?: string | number;
    method?: string;
    params?: Record<string, unknown>;
}

export interface VoiceBridgeResponse {
    id?: string | number;
    ok: boolean;
    result?: unknown;
    error?: string;
}

export interface VoiceBridgeHandlers {
    input?: (text: string, enter: boolean) => unknown | Promise<unknown>;
    prompt?: (text: string) => unknown | Promise<unknown>;
    capture?: () => unknown | Promise<unknown>;
    status?: () => unknown | Promise<unknown>;
}

export interface VoiceBridgeServerOptions {
    socketPath: string;
    handlers: VoiceBridgeHandlers;
}

export class VoiceBridgeServer {
    private server: net.Server | undefined;

    constructor(private readonly options: VoiceBridgeServerOptions) {}

    get socketPath(): string {
        return this.options.socketPath;
    }

    start(): void {
        if (this.server) {
            return;
        }
        removeStaleSocket(this.options.socketPath);
        this.server = net.createServer(socket => this.handleSocket(socket));
        this.server.listen(this.options.socketPath);
    }

    stop(): void {
        if (!this.server) {
            return;
        }
        this.server.close();
        this.server = undefined;
        removeStaleSocket(this.options.socketPath);
    }

    private handleSocket(socket: net.Socket): void {
        let buffer = '';
        socket.setEncoding('utf8');
        socket.on('data', chunk => {
            buffer += chunk;
            let newline = buffer.indexOf('\n');
            while (newline >= 0) {
                const line = buffer.slice(0, newline).trim();
                buffer = buffer.slice(newline + 1);
                if (line) {
                    void this.handleLine(socket, line);
                }
                newline = buffer.indexOf('\n');
            }
        });
    }

    private async handleLine(socket: net.Socket, line: string): Promise<void> {
        let request: VoiceBridgeRequest;
        try {
            request = JSON.parse(line) as VoiceBridgeRequest;
        } catch (error) {
            writeResponse(socket, { ok: false, error: `invalid json: ${String(error)}` });
            return;
        }

        try {
            writeResponse(socket, await this.dispatch(request));
        } catch (error) {
            writeResponse(socket, {
                id: request.id,
                ok: false,
                error: error instanceof Error ? error.message : String(error),
            });
        }
    }

    private async dispatch(request: VoiceBridgeRequest): Promise<VoiceBridgeResponse> {
        const params = request.params || {};
        switch (request.method) {
            case 'terminal.input':
                if (!this.options.handlers.input) {
                    throw new Error('terminal.input handler is not available');
                }
                return {
                    id: request.id,
                    ok: true,
                    result: await this.options.handlers.input(String(params.text || ''), params.enter !== false),
                };
            case 'terminal.prompt':
                if (!this.options.handlers.prompt) {
                    throw new Error('terminal.prompt handler is not available');
                }
                return {
                    id: request.id,
                    ok: true,
                    result: await this.options.handlers.prompt(String(params.text || '')),
                };
            case 'terminal.capture':
                if (!this.options.handlers.capture) {
                    throw new Error('terminal.capture handler is not available');
                }
                return { id: request.id, ok: true, result: await this.options.handlers.capture() };
            case 'status':
                if (!this.options.handlers.status) {
                    throw new Error('status handler is not available');
                }
                return { id: request.id, ok: true, result: await this.options.handlers.status() };
            default:
                throw new Error(`unknown method: ${request.method || ''}`);
        }
    }
}

function writeResponse(socket: net.Socket, response: VoiceBridgeResponse): void {
    socket.write(`${JSON.stringify(response)}\n`);
}

function removeStaleSocket(socketPath: string): void {
    try {
        if (fs.existsSync(socketPath)) {
            fs.unlinkSync(socketPath);
        }
    } catch (_) {
        // Let listen() surface the real error if the socket cannot be replaced.
    }
}
