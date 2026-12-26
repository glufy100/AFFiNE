// Standalone stdio client copied out of app.asar. Only Node built-ins are
// available here. Never use stdout for logs or print connection details.
import { unwatchFile, watchFile } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { connect } from 'node:net';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

// Reopen the private endpoint for every tool call. A stopped workspace cannot
// silently redirect existing clients to a different workspace.
async function forward(method: string, params: unknown) {
  const info = await readFile(join(__dirname, 'session.json'), 'utf8');
  const { path, token } = JSON.parse(info) as { path: string; token: string };
  return new Promise<unknown>((resolve, reject) => {
    const socket = connect({ path });
    socket.setEncoding('utf8');
    socket.setTimeout(30000, () => socket.destroy(new Error('Timeout')));
    socket.on('error', reject);
    socket.on('connect', () =>
      socket.write(JSON.stringify({ token, method, params }) + '\n')
    );
    let result = '';
    socket.on('data', chunk => {
      result += chunk;
      if (result.length > 4_100_000)
        socket.destroy(new Error('Oversize response'));
    });
    socket.on('end', () => {
      try {
        resolve(JSON.parse(result));
      } catch {
        reject(new Error('Disconnected'));
      }
    });
  });
}

function send(id: string | number | null, response: object) {
  process.stdout.write(
    JSON.stringify({ jsonrpc: '2.0', id, ...response }) + '\n'
  );
}

async function serve() {
  let initialized = false;
  const file = join(__dirname, 'session.json');
  let watching = false;
  const changed = () =>
    process.stdout.write(
      JSON.stringify({
        jsonrpc: '2.0',
        method: 'notifications/tools/list_changed',
      }) + '\n'
    );
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of lines) {
    if (line.length > 3_000_000) {
      send(null, { error: { code: -32600, message: 'Request too large' } });
      continue;
    }
    let request;
    try {
      request = JSON.parse(line);
    } catch {
      send(null, { error: { code: -32700, message: 'Invalid JSON' } });
      continue;
    }
    if (request?.jsonrpc !== '2.0' || typeof request.method !== 'string') {
      send(null, { error: { code: -32600, message: 'Invalid request' } });
      continue;
    }
    const { id, method, params } = request;
    if (id === undefined) {
      if (initialized && method === 'notifications/initialized' && !watching) {
        watching = true;
        watchFile(file, { interval: 350, persistent: false }, changed);
        lines.once('close', () => unwatchFile(file, changed));
      }
      continue;
    }
    if (typeof id !== 'number' && typeof id !== 'string') {
      send(null, { error: { code: -32600, message: 'Invalid ID' } });
      continue;
    }
    if (method === 'initialize') {
      initialized = true;
      send(id, {
        result: {
          protocolVersion: versions.includes(params?.protocolVersion)
            ? params.protocolVersion
            : versions[0],
          capabilities: { tools: { listChanged: true } },
          serverInfo: { name: 'affine-local', version: '1.0.0' },
        },
      });
    } else if (method === 'ping') {
      send(id, { result: {} });
    } else if (
      !initialized ||
      (method !== 'tools/list' && method !== 'tools/call')
    ) {
      send(id, { error: { code: -32601, message: 'Method unavailable' } });
    } else {
      try {
        send(id, { result: await forward(method, params) });
      } catch {
        send(id, {
          error: {
            code: -32000,
            message:
              'Open the selected AFFiNE workspace and enable Local MCP. Check for changes before retrying a write.',
          },
        });
      }
    }
  }
}

serve().catch(() => {
  process.exitCode = 1;
});
