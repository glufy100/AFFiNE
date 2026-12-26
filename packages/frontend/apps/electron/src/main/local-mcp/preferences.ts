import {
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

import type { Grants } from './tools';

export const readOnly = { create: false, edit: false, delete: false };
export function normalize(grants: Grants): Grants {
  return {
    create: grants?.create === true,
    edit: grants?.edit === true,
    delete: grants?.delete === true,
  };
}

// The profile directory is scoped to the endpoint (server, workspace, account).
// A corrupt or older settings file is never treated as consent to start.
function preference(
  directory: string
): { workspaceId: string; grants: Grants } | null {
  try {
    const data = JSON.parse(
      readFileSync(join(directory, 'preferences.json'), 'utf8')
    );
    if (
      data?.version === 1 &&
      data.enabled === true &&
      typeof data.workspaceId === 'string' &&
      /^[a-zA-Z0-9_-]{1,256}$/.test(data.workspaceId) &&
      Object.keys(readOnly).every(k => typeof data.grants?.[k] === 'boolean')
    )
      return { workspaceId: data.workspaceId, grants: normalize(data.grants) };
  } catch {
    /* Missing settings mean disabled. */
  }
  return null;
}
export function readPreference(directory: string) {
  return preference(directory)?.grants ?? null;
}
// Startup needs only workspace IDs. Permissions are restored separately by
// the tab after it knows the current workspace, server and account.
export function enabledWorkspaces(profile: string) {
  const root = join(profile, 'local-mcp');
  const ids = new Set<string>();
  try {
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory() || !/^[a-f0-9]{32}$/.test(entry.name)) continue;
      const data = preference(join(root, entry.name));
      if (data) ids.add(data.workspaceId);
      if (ids.size >= 8) break;
    }
  } catch {
    /* A fresh profile has no endpoint directory. */
  }
  return [...ids];
}
export function remember(
  directory: string,
  grants: Grants | null,
  workspaceId?: string
) {
  const file = join(directory, 'preferences.json');
  if (!grants) {
    try {
      unlinkSync(file);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    return;
  }
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  // Revoke the previous consent before attempting to save narrower rights.
  remember(directory, null);
  writeFileSync(
    file + '.tmp',
    JSON.stringify({
      version: 1,
      workspaceId,
      enabled: true,
      grants: normalize(grants),
    }),
    { mode: 0o600 }
  );
  renameSync(file + '.tmp', file);
}
