import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type Socket } from 'node:net';
import { join } from 'node:path';

import {
  describeTools,
  discover,
  type Grants,
  invalidCall,
  type LocalMcpRequest,
  parseCall,
} from './tools';

function failure(message: string, code = 'RESPONSE_TOO_LARGE', field?: string) {
  const error = { code, message, field };
  return {
    isError: true,
    structuredContent: { error },
    content: [{ type: 'text', text: JSON.stringify({ error }) }],
  };
}

export function clientPath(profile: string, workspace: string) {
  // Never use workspace names or external server URLs as path components.
  const key = createHash('sha256').update(workspace).digest('hex').slice(0, 32);
  return join(profile, 'local-mcp', key);
}

export class LocalMcpServer {
  readonly session = randomUUID();
  private readonly token = randomBytes(32).toString('hex');
  private readonly sockets = new Set<Socket>();
  private readonly pending = new Map<string, Socket>();
  private readonly server = createServer(socket => this.accept(socket));
  private socketDir?: string;
  private active = false;
  private grants: Grants = { create: false, edit: false, delete: false };
  private closed = false;

  constructor(
    private readonly directory: string,
    private readonly dispatch: (request: LocalMcpRequest) => void,
    private readonly synced = false
  ) {}

  async start(clientFile: string) {
    mkdirSync(this.directory, { recursive: true, mode: 0o700 });
    const client = join(this.directory, 'client.cjs');
    writeFileSync(client, readFileSync(clientFile), { mode: 0o600 });
    let path: string;
    if (process.platform === 'win32') {
      path = '\\\\.\\pipe\\affine-mcp-' + this.session;
    } else {
      // Keep the socket short enough for macOS even with a long profile path.
      this.socketDir = mkdtempSync('/tmp/affine-mcp-');
      path = join(this.socketDir, 'ipc');
    }
    await new Promise<void>((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(path, () => {
        this.server.off('error', reject);
        resolve();
      });
    });
    this.server.on('error', () => this.stop());
    if (this.closed) {
      this.server.close();
      throw new Error('Workspace closed');
    }
    this.active = true;
    writeFileSync(
      join(this.directory, 'session.json'),
      JSON.stringify({ path, token: this.token }),
      { mode: 0o600 }
    );
    const macRuntime = '/Applications/ChatGPT.app/Contents/Resources/node';
    const node =
      process.platform === 'darwin' && existsSync(macRuntime)
        ? macRuntime
        : 'node';
    const macCodex =
      '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex';
    const codex =
      process.platform === 'darwin' && existsSync(macCodex)
        ? macCodex
        : 'codex';
    return { client, node, codex, session: this.session };
  }

  setGrants(grants: Grants) {
    this.grants = {
      create: grants?.create === true,
      edit: grants?.edit === true,
      delete: grants?.delete === true,
    };
    if (this.active) {
      const now = new Date();
      utimesSync(join(this.directory, 'session.json'), now, now);
    }
  }

  private accept(socket: Socket) {
    if (!this.active || this.sockets.size >= 12) {
      socket.destroy();
      return;
    }
    this.sockets.add(socket);
    const requestId = randomUUID();
    socket.on('close', () => {
      this.sockets.delete(socket);
      this.pending.delete(requestId);
    });
    socket.on('error', () => socket.destroy());
    socket.setEncoding('utf8');
    socket.setTimeout(25000, () => socket.destroy());
    let line = '';
    const receive = (chunk: string) => {
      line += chunk;
      if (line.length > 3_100_000) {
        socket.destroy();
        return;
      }
      if (!line.includes('\n')) return;
      socket.off('data', receive);
      try {
        const { token, method, params } = JSON.parse(line);
        if (!this.active || token !== this.token) {
          socket.destroy();
          return;
        }
        if (method === 'tools/list') {
          socket.end(
            JSON.stringify({ tools: describeTools(this.grants, this.synced) })
          );
          return;
        }
        const call =
          method === 'tools/call' &&
          parseCall(params?.name, params?.arguments, this.grants, this.synced);
        if (!call) {
          const issue = invalidCall(
            params?.name,
            params?.arguments,
            this.grants,
            this.synced
          );
          socket.end(
            JSON.stringify(
              failure(
                issue.message,
                issue.code,
                'field' in issue ? issue.field : undefined
              )
            )
          );
          return;
        }
        this.pending.set(requestId, socket);
        if (call.call.name === 'discover_tools') {
          this.reply(
            requestId,
            JSON.stringify(
              discover(this.grants, this.synced, call.call.args.domain)
            ),
            false
          );
          return;
        }
        if (call.call.name === 'export_canvas') {
          // A slow sync or unresponsive renderer is not a disabled workspace.
          // Return a tool error before the generic socket timeout.
          const deadline = setTimeout(() => {
            if (this.pending.delete(requestId))
              socket.end(
                JSON.stringify(
                  failure(
                    'The canvas was not ready in time. Retry or select a smaller area.',
                    'CANVAS_TIMEOUT'
                  )
                )
              );
          }, 15000);
          socket.once('close', () => clearTimeout(deadline));
        }
        this.dispatch({ session: this.session, requestId, ...call });
      } catch {
        socket.destroy();
      }
    };
    socket.on('data', receive);
  }

  reply(requestId: string, text: string, failed: boolean, image?: string) {
    const socket = this.pending.get(requestId);
    if (!socket) return;
    this.pending.delete(requestId);
    let structuredContent;
    if (failed) {
      try {
        structuredContent = JSON.parse(text);
      } catch {
        structuredContent = { error: { code: 'FAILED', message: text } };
      }
    }
    const response = JSON.stringify({
      structuredContent,
      isError: failed,
      content: [
        { type: 'text', text },
        ...(image && !failed
          ? [
              {
                type: 'image',
                data: image,
                mimeType: image.startsWith('iVBORw0KGgo')
                  ? 'image/png'
                  : 'image/jpeg',
              },
            ]
          : []),
      ],
    });
    socket.end(
      response.length <= 4_000_000
        ? response
        : JSON.stringify(failure('Response too large. Request less data.'))
    );
  }

  stop() {
    this.closed = true;
    if (this.server.listening) this.server.close();
    for (const socket of this.sockets) socket.destroy();
    this.pending.clear();
    if (this.active) {
      this.active = false;
      rmSync(join(this.directory, 'session.json'), { force: true });
    }
    if (this.socketDir)
      rmSync(this.socketDir, { recursive: true, force: true });
  }
}
