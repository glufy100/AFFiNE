import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it, vi } from 'vitest';

import {
  enabledWorkspaces,
  readPreference,
  remember,
} from '../../src/main/local-mcp/preferences';
import { clientPath, LocalMcpServer } from '../../src/main/local-mcp/server';
import {
  describeTools,
  discover,
  parseCall,
} from '../../src/main/local-mcp/tools';

const read = { create: false, edit: false, delete: false };
const create = { ...read, create: true };
describe('local MCP', () => {
  it('advertises only the allowed tools and rejects write calls in read-only mode', () => {
    expect(describeTools(read).map(t => t.name)).toEqual(
      expect.arrayContaining([
        'list_documents',
        'doc_search',
        'read_document',
        'read_spreadsheet',
      ])
    );
    const args = { docId: 'note', text: 'hello' };
    expect(parseCall('append_to_document', args, read)).toBeUndefined();
    expect(parseCall('append_to_document', args, create)?.call.args).toEqual(
      args
    );
    expect(
      parseCall('create_document', { title: 'hello', text: 'body' }, read)
    ).toBeUndefined();
    expect(
      parseCall('delete_document', { docId: 'note' }, create)
    ).toBeUndefined();
  });

  it('exposes document change checkpoints with read access and requires both write grants for report templates', () => {
    expect(parseCall('list_document_changes', {}, read)?.permission).toBe(
      'read'
    );
    expect(
      parseCall(
        'list_document_changes',
        {
          checkpoint: {
            workspaceId: 'w',
            entries: [{ docId: 'd', revision: 'r' }],
          },
        },
        read
      )?.call.name
    ).toBe('list_document_changes');
    const args = { title: 'TP Réseau', preview: true };
    expect(parseCall('create_report_template', args, read)).toBeUndefined();
    expect(parseCall('create_report_template', args, create)).toBeUndefined();
    expect(
      parseCall('create_report_template', args, { ...create, edit: true })
        ?.requiredGrants
    ).toEqual(['create', 'edit']);
    expect(
      parseCall(
        'create_report_template',
        { ...args, expectedPlan: 'invalid' },
        { ...create, edit: true }
      )
    ).toBeUndefined();
    const view = {
      docId: 'd',
      sourceDocId: 's',
      layout: 'gantt',
      ganttFields: { start: 'B', duration: 'C', progress: '' },
    };
    expect(parseCall('create_view', view, create)?.call.args).toEqual(view);
  });

  it('authorizes read inspection independently and rejects spoofed writer IDs in representation edits', () => {
    const args = {
      docId: 'D',
      representation: { kind: 'spreadsheet', cell: 'A1', view: 'sheet' },
    };
    expect(
      parseCall('inspect_cell_representation', args, read)?.permission
    ).toBe('read');
    const write = { ...args, action: 'select_authority' };
    expect(
      parseCall('change_cell_representation', write, read)
    ).toBeUndefined();
    const edit = { ...read, edit: true };
    expect(
      parseCall('change_cell_representation', write, edit)?.permission
    ).toBe('edit');
    expect(
      parseCall(
        'inspect_cell_representation',
        {
          docId: 'D',
          representation: { kind: 'connector', elementId: 'edge' },
        },
        read
      )?.permission
    ).toBe('read');
    expect(
      parseCall(
        'change_cell_representation',
        { ...write, representation: { kind: 'connector', elementId: 'edge' } },
        edit
      )?.permission
    ).toBe('edit');
    const typed = {
      docId: 'D',
      elementId: 'edge',
      property: 'strokeWidth',
      action: 'link',
      sourceDocId: 'S',
      cell: 'A1',
    };
    expect(parseCall('bind_connector_property', typed, read)).toBeUndefined();
    expect(parseCall('bind_connector_property', typed, edit)?.permission).toBe(
      'edit'
    );
    expect(
      parseCall(
        'bind_connector_property',
        { ...typed, property: 'rotate' },
        edit
      )
    ).toBeUndefined();
    expect(
      parseCall(
        'change_cell_representation',
        {
          ...write,
          representation: {
            kind: 'connector',
            elementId: 'edge',
            property: 'stroke',
          },
        },
        edit
      )?.permission
    ).toBe('edit');
    expect(
      parseCall(
        'change_cell_representation',
        {
          ...write,
          representation: {
            kind: 'shape',
            elementId: 'edge',
            property: 'stroke',
          },
        },
        edit
      )
    ).toBeUndefined();
    expect(
      parseCall(
        'change_cell_representation',
        { ...write, writer: 'sheet' },
        edit
      )
    ).toBeUndefined();
    expect(
      parseCall(
        'change_cell_representation',
        {
          ...write,
          representation: { ...write.representation, writer: 'sheet' },
        },
        edit
      )
    ).toBeUndefined();
  });

  it('guards local database scalar and shape binding schemas against writer/source impersonation', () => {
    const scalar = {
      docId: 'D',
      representation: { kind: 'native-view', databaseId: 'DB', viewId: 'V' },
      rowId: 'R',
      columnId: 'C',
    };
    const edit = { ...read, edit: true };
    expect(
      parseCall('inspect_database_representation', scalar, read)?.permission
    ).toBe('read');
    expect(
      parseCall(
        'change_database_representation',
        { ...scalar, action: 'write', value: 3 },
        read
      )
    ).toBeUndefined();
    expect(
      parseCall(
        'change_database_representation',
        { ...scalar, action: 'write', value: 3 },
        edit
      )?.permission
    ).toBe('edit');
    expect(
      parseCall(
        'change_database_representation',
        {
          ...scalar,
          representation: { ...scalar.representation, writer: 'fake' },
          action: 'select_authority',
        },
        edit
      )
    ).toBeUndefined();
    expect(
      parseCall(
        'change_database_representation',
        { ...scalar, action: 'write', value: '3' },
        edit
      )
    ).toBeUndefined();
    expect(
      parseCall(
        'recover_database_authority',
        { docId: 'D', databaseId: 'DB', rowId: 'R', columnId: 'C' },
        edit
      )?.permission
    ).toBe('edit');
    const style = {
      docId: 'D',
      elementId: 'S',
      property: 'fillColor',
      action: 'link',
      sourceDocId: 'D',
      cell: 'A1',
    };
    expect(parseCall('bind_shape_property', style, read)).toBeUndefined();
    expect(parseCall('bind_shape_property', style, edit)?.permission).toBe(
      'edit'
    );
    expect(
      parseCall('bind_shape_property', { ...style, property: 'stroke' }, edit)
    ).toBeUndefined();
    expect(
      parseCall(
        'inspect_cell_representation',
        {
          docId: 'D',
          representation: {
            kind: 'shape',
            elementId: 'S',
            property: 'strokeWidth',
          },
        },
        read
      )?.permission
    ).toBe('read');
  });

  it('exposes synchronized group inspection to read grants and placement to creation grants', () => {
    const args = {
      docId: 'D',
      sourceDocId: 'S',
      groupId: 'G',
      bounds: { x: 0, y: 0, width: 300, height: 200 },
    };
    expect(
      parseCall('inspect_canvas_group', { docId: 'S', groupId: 'G' }, read)
        ?.permission
    ).toBe('read');
    expect(
      parseCall(
        'inspect_canvas_group_instance',
        { docId: 'D', blockId: 'I' },
        read
      )?.permission
    ).toBe('read');
    expect(
      parseCall('place_canvas_group_instance', args, read)
    ).toBeUndefined();
    expect(
      parseCall('place_canvas_group_instance', args, { ...read, create: true })
    ).toBeUndefined();
    expect(
      parseCall('place_canvas_group_instance', args, {
        ...read,
        create: true,
        edit: true,
      })
    ).toMatchObject({
      permission: 'create',
      requiredGrants: ['create', 'edit'],
    });
    expect(
      parseCall(
        'place_canvas_group_instance',
        { ...args, sourceWorkspaceId: 'foreign' },
        { ...read, create: true, edit: true }
      )
    ).toBeUndefined();
  });

  it('hides local-only authorities in synced discovery and validates real todo/group/pinned relation schemas', () => {
    const all = { create: true, edit: true, delete: true };
    const names = describeTools(all, true).map(t => t.name);
    for (const name of [
      'inspect_todo_representation',
      'change_todo_representation',
      'list_todo_authorities',
      'recover_todo_authority',
      'inspect_database_representation',
      'change_database_representation',
      'list_database_authorities',
      'recover_database_authority',
      'inspect_native_source_lock',
      'change_native_source_lock',
      'list_native_source_locks',
      'inspect_pinned_database_cell',
      'change_pinned_database_cell',
    ])
      expect(names).not.toContain(name);
    const task = {
      docId: 'D',
      representation: { kind: 'linked', blockId: 'L' },
    };
    expect(
      parseCall('inspect_todo_representation', task, read)?.permission
    ).toBe('read');
    expect(
      parseCall('inspect_todo_representation', task, read, true)
    ).toBeUndefined();
    expect(
      parseCall(
        'change_todo_representation',
        { ...task, action: 'write', checked: true },
        all
      )?.permission
    ).toBe('edit');
    expect(
      parseCall(
        'change_todo_representation',
        { ...task, action: 'write', checked: 'yes' },
        all
      )
    ).toBeUndefined();
    expect(
      parseCall(
        'change_todo_representation',
        {
          ...task,
          representation: { ...task.representation, writer: 'fake' },
          action: 'select_authority',
        },
        all
      )
    ).toBeUndefined();
    expect(
      parseCall(
        'inspect_cell_representation',
        { docId: 'D', representation: { kind: 'group', elementId: 'G' } },
        read
      )?.permission
    ).toBe('read');
    expect(
      parseCall(
        'batch_spreadsheet',
        {
          docId: 'D',
          operations: [
            {
              kind: 'link',
              range: 'A1:A3',
              sourceDocId: 'D',
              databaseId: 'DB',
              rowIds: ['R1', 'R2'],
              columns: ['C'],
            },
          ],
        },
        all
      )?.permission
    ).toBe('edit');
  });

  it('validates native source-only fields, pinned scalar and frame representations without accepting arbitrary writer or text payload', () => {
    const all = { create: true, edit: true, delete: true };
    const lock = {
      docId: 'D',
      representation: { kind: 'native', blockId: 'B' },
      field: { kind: 'cell', rowId: 'R', columnId: 'C' },
    };
    expect(
      parseCall('inspect_native_source_lock', lock, read)?.permission
    ).toBe('read');
    expect(
      parseCall('inspect_native_source_lock', lock, read, true)
    ).toBeUndefined();
    expect(
      parseCall('change_native_source_lock', { ...lock, locked: true }, all)
        ?.permission
    ).toBe('edit');
    expect(
      parseCall(
        'change_native_source_lock',
        { ...lock, locked: true, text: 'unapproved' },
        all
      )
    ).toBeUndefined();
    expect(
      parseCall(
        'change_native_source_lock',
        {
          ...lock,
          representation: { ...lock.representation, writer: 'fake' },
          locked: true,
        },
        all
      )
    ).toBeUndefined();
    expect(
      parseCall(
        'change_native_source_lock',
        {
          ...lock,
          owner: 'representation',
          locked: true,
        },
        all
      )?.permission
    ).toBe('edit');
    expect(
      parseCall(
        'change_native_source_lock',
        {
          ...lock,
          owner: 'arbitrary-doc',
          locked: true,
        },
        all
      )
    ).toBeUndefined();
    const cell = { docId: 'D', cell: 'a2' };
    expect(
      parseCall('inspect_pinned_database_cell', cell, read)?.permission
    ).toBe('read');
    expect(
      parseCall(
        'change_pinned_database_cell',
        { ...cell, action: 'write', value: 12 },
        all
      )?.permission
    ).toBe('edit');
    expect(
      parseCall(
        'change_pinned_database_cell',
        { ...cell, action: 'write', value: '12' },
        all
      )
    ).toBeUndefined();
    expect(
      parseCall(
        'change_pinned_database_cell',
        { ...cell, action: 'write', value: 12, sourceDocId: 'fake' },
        all
      )
    ).toBeUndefined();
    expect(
      parseCall(
        'inspect_cell_representation',
        { docId: 'D', representation: { kind: 'frame', elementId: 'F' } },
        read
      )?.permission
    ).toBe('read');
  });

  it('exposes explicit member and triple-revision shared binding tools without accepting a writer or arbitrary source', () => {
    const all = { create: true, edit: true, delete: true };
    const member = { docId: 'D', blockId: 'I', memberId: 'S' };
    expect(
      parseCall('list_canvas_group_members', { docId: 'D', blockId: 'I' }, read)
        ?.permission
    ).toBe('read');
    expect(
      parseCall(
        'change_canvas_group_member',
        { ...member, change: { field: 'strokeWidth', value: 4 } },
        read
      )
    ).toBeUndefined();
    expect(
      parseCall(
        'change_canvas_group_member',
        { ...member, change: { field: 'strokeWidth', value: 4 } },
        all
      )?.permission
    ).toBe('edit');
    expect(
      parseCall(
        'change_canvas_group_member',
        { ...member, change: { field: 'rotate', value: 5 } },
        all
      )
    ).toBeUndefined();
    expect(
      parseCall(
        'inspect_canvas_group_linked_cell',
        { ...member, field: 'label' },
        read
      )?.permission
    ).toBe('read');
    expect(
      parseCall(
        'change_canvas_group_linked_cell',
        { ...member, field: 'label', value: 'Router' },
        all
      )?.permission
    ).toBe('edit');
    expect(
      parseCall(
        'change_canvas_group_linked_cell',
        { ...member, field: 'label', value: 'Router', writer: 'fake' },
        all
      )
    ).toBeUndefined();
    expect(
      parseCall(
        'change_canvas_group_linked_cell',
        { ...member, field: 'label', value: 'Router', sourceDocId: 'fake' },
        all
      )
    ).toBeUndefined();
    expect(
      parseCall(
        'inspect_pinned_database_cell',
        { docId: 'D', cell: 'A2', view: 'chart-block:C' },
        read
      )?.permission
    ).toBe('read');
    expect(
      parseCall(
        'inspect_pinned_database_cell',
        { docId: 'D', cell: 'A2', view: 'chart:canvas:chart:K' },
        read
      )?.permission
    ).toBe('read');
    expect(
      parseCall(
        'inspect_pinned_database_cell',
        { docId: 'D', cell: 'A2', view: 'schedule:D:B' },
        read
      )?.permission
    ).toBe('read');
    expect(
      parseCall(
        'inspect_pinned_database_cell',
        { docId: 'D', cell: 'A2', view: 'arbitrary' },
        read
      )
    ).toBeUndefined();
  });

  it('keeps creation, editing and deletion independent in discovery and execution', () => {
    const grants = { create: true, edit: true, delete: true };
    const catalog = describeTools(grants);
    expect(new Set(catalog.map(t => t.name)).size).toBe(catalog.length);
    expect(describeTools(read).every(t => t.annotations.readOnlyHint)).toBe(
      true
    );
    for (const [permission, name, args] of [
      ['create', 'create_document', { title: 'Item', text: 'body' }],
      [
        'edit',
        'write_cells',
        { docId: 'd', cells: [{ cell: 'A2', value: 42 }] },
      ],
      ['delete', 'trash_document', { docId: 'd', expectedTitle: 'Item' }],
    ] as const) {
      const allowed = { ...read, [permission]: true };
      const denied = { ...grants, [permission]: false };
      expect(describeTools(allowed).some(t => t.name === name)).toBe(true);
      expect(parseCall(name, args, allowed)?.permission).toBe(permission);
      expect(describeTools(denied).some(t => t.name === name)).toBe(false);
      expect(parseCall(name, args, denied)).toBeUndefined();
    }
  });

  it('restricts note batches to edits and advertises a valid example', () => {
    const edit = { ...read, edit: true };
    const args = {
      docId: 'note',
      operations: [{ blockId: 'line', expectedText: 'Draft', text: 'Updated' }],
    };
    for (const grant of [read, create, { ...read, delete: true }])
      expect(parseCall('batch_blocks', args, grant)).toBeUndefined();
    expect(parseCall('batch_blocks', args, edit)?.permission).toBe('edit');
    for (const operations of [
      [],
      Array.from({ length: 101 }, () => args.operations[0]),
      [{ ...args.operations[0], format: { link: 'file:///tmp/test' } }],
      [{ blockId: 'other', text: 'no expected text' }],
      [{ ...args.operations[0], docId: 'other' }],
      [{ ...args.operations[0], kind: 'delete' }],
    ])
      expect(
        parseCall('batch_blocks', { ...args, operations }, edit)
      ).toBeUndefined();
    const sample = discover(edit, false, 'notes').results[0].tools.find(
      t => typeof t !== 'string' && t.name === 'batch_blocks'
    );
    expect(
      sample &&
        typeof sample !== 'string' &&
        parseCall(sample.name, sample.example, edit)?.permission
    ).toBe('edit');
  });

  it('only exposes synced workspace commands when supported, and enforces combined grants', () => {
    const full = { create: true, edit: true, delete: true };
    const local = describeTools(full);
    const synced = describeTools(full, true);
    const localNames = new Set(local.map(tool => tool.name));
    const syncedNames = new Set(synced.map(tool => tool.name));
    expect(
      [...syncedNames].filter(name => !localNames.has(name)).sort()
    ).toEqual([
      'add_comment',
      'get_sharing',
      'list_comments',
      'resolve_comment',
      'set_sharing',
    ]);
    // Source-authority and pinned-database tools require local workspaces.
    // Compare the actual names, not a net count that can mask exposure changes.
    expect(
      [...localNames].filter(name => !syncedNames.has(name)).sort()
    ).toEqual([
      'change_database_representation',
      'change_native_source_lock',
      'change_pinned_database_cell',
      'change_todo_representation',
      'inspect_database_representation',
      'inspect_native_source_lock',
      'inspect_pinned_database_cell',
      'inspect_todo_representation',
      'list_database_authorities',
      'list_native_source_locks',
      'list_todo_authorities',
      'recover_database_authority',
      'recover_todo_authority',
    ]);
    expect(parseCall('get_sharing', { docId: 'x' }, full)).toBeUndefined();
    expect(
      parseCall('get_sharing', { docId: 'x' }, read, true)?.permission
    ).toBe('read');
    expect(
      parseCall(
        'undo_change',
        { docId: 'x', changeId: 'y' },
        { ...full, delete: false }
      )
    ).toBeUndefined();
    expect(
      parseCall(
        'run_button',
        { docId: 'x', blockId: 'b', expectedName: 'A' },
        { ...full, create: false }
      )
    ).toBeUndefined();
    for (const entry of synced)
      expect(JSON.stringify(entry.inputSchema)).not.toContain('"items":[');
    expect(
      parseCall(
        'draw_path',
        {
          docId: 'x',
          points: [
            [1, 3],
            [2, 4, 5],
          ],
          width: 1,
          color: '#123456',
        },
        full
      )
    ).toBeUndefined();
  });

  it('refuses arbitrary workspace selectors and invalid or oversized arguments', () => {
    expect(
      parseCall('list_documents', { workspace: 'other' }, create)
    ).toBeUndefined();
    expect(parseCall('doc_search', { query: '  ' }, read)).toBeUndefined();
    expect(
      parseCall('read_document', { docId: 'note', offset: -1 }, read)
    ).toBeUndefined();
    expect(
      parseCall(
        'create_document',
        { title: 'x', text: 'a'.repeat(12001) },
        create
      )
    ).toBeUndefined();
    expect(
      parseCall('read_spreadsheet', { docId: 'note', range: 'A1:B3' }, read)
        ?.call.name
    ).toBe('read_spreadsheet');
  });

  it('authenticates requests, rechecks revoked writes and removes the endpoint on stop', async () => {
    const root = mkdtempSync(join(tmpdir(), 'affine-mcp-test-'));
    const dir = clientPath(root, 'workspace-a');
    expect(dir).not.toEqual(clientPath(root, 'workspace-b'));
    const dispatch = vi.fn();
    const server = new LocalMcpServer(dir, dispatch);
    const file = join(dir, 'session.json');
    try {
      await server.start(fileURLToPath(import.meta.url));
      if (process.platform !== 'win32')
        expect(statSync(file).mode & 0o077).toBe(0);
      const { path, token } = JSON.parse(readFileSync(file, 'utf8'));
      const send = (secret: string) => {
        return new Promise<string>((resolve, reject) => {
          const socket = connect({ path });
          let result = '';
          socket.on('error', reject);
          socket.on('data', data => (result += data.toString()));
          socket.on('end', () => resolve(result));
          socket.on('connect', () => {
            socket.write(
              JSON.stringify({
                token: secret,
                method: 'tools/call',
                params: {
                  name: 'create_document',
                  arguments: { title: 'Title', text: 'hello' },
                },
              }) + '\n'
            );
          });
        });
      };
      server.setGrants(create);
      expect(await send('invalid')).toBe('');
      expect(dispatch).not.toHaveBeenCalled();
      dispatch.mockImplementationOnce(({ requestId }) =>
        server.reply(requestId, 'ok', false)
      );
      expect(JSON.parse(await send(token)).content[0].text).toBe('ok');
      dispatch.mockImplementationOnce(({ requestId }) =>
        server.reply(
          requestId,
          JSON.stringify({ error: { code: 'DOCUMENT_UNAVAILABLE' } }),
          true,
          'synthetic-image'
        )
      );
      const denied = JSON.parse(await send(token));
      expect(denied.isError).toBe(true);
      expect(denied.content).toHaveLength(1);
      expect(denied.content[0].type).toBe('text');
      expect(JSON.stringify(denied)).not.toContain('synthetic-image');
      server.setGrants(read);
      expect(JSON.parse(await send(token)).isError).toBe(true);
      expect(dispatch).toHaveBeenCalledTimes(2);
      server.stop();
      expect(existsSync(file)).toBe(false);
    } finally {
      server.stop();
      rmSync(root, { recursive: true, force: true });
    }
  });
});

it('persists exact grants by scoped endpoint and fails closed on damaged preferences', () => {
  const root = mkdtempSync(join(tmpdir(), 'mcp-preferences-'));
  try {
    const first = clientPath(
      root,
      JSON.stringify(['local', 'sample', 'account-a'])
    );
    const second = clientPath(
      root,
      JSON.stringify(['local', 'sample', 'account-b'])
    );
    const other = clientPath(
      root,
      JSON.stringify(['local', 'other', 'account-a'])
    );
    remember(first, create, 'sample');
    remember(other, read, 'other');
    expect(enabledWorkspaces(root).sort()).toEqual(['other', 'sample']);
    expect(readPreference(first)).toEqual(create);
    expect(readPreference(second)).toBeNull();
    expect(readPreference(other)).toEqual(read);
    remember(first, null);
    expect(enabledWorkspaces(root)).toEqual(['other']);
    writeFileSync(
      join(other, 'preferences.json'),
      JSON.stringify({
        version: 1,
        enabled: true,
        workspaceId: 'other',
        grants: { ...read, edit: 'true' },
      })
    );
    expect(readPreference(other)).toBeNull();
    expect(enabledWorkspaces(root)).toEqual([]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it('lists each allowed tool once and gives executable examples by domain', () => {
  const grants = { create: true, edit: true, delete: true };
  for (const synced of [true, false]) {
    const catalog = describeTools(grants, synced);
    const discovery = discover(grants, synced);
    const names = discovery.results.flatMap(group => group.tools);
    expect(names).toHaveLength(catalog.length);
    expect(
      discovery.results.find(group => group.domain === 'notes')?.tools
    ).toContain('add_columns');
    expect(new Set(names)).toEqual(new Set(catalog.map(t => t.name)));
    for (const { domain } of discovery.results) {
      for (const tool of discover(grants, synced, domain).results[0].tools) {
        if (typeof tool !== 'string' && tool.example)
          expect(
            parseCall(tool.name, tool.example, grants, synced),
            tool.name
          ).toBeDefined();
      }
    }
  }
});

it('requires every grant used by a batch and advertises a permitted example', () => {
  const shape = {
    kind: 'shape',
    shape: 'rect',
    key: 'A',
    bounds: { x: 0, y: 0, width: 150, height: 50 },
  };
  const edit = { kind: 'update_shape', elementId: 'B', text: 'Changed' };
  const link = { kind: 'update_connector', elementId: 'L', to: 'A' };
  const remove = { kind: 'delete', elementId: 'C' };
  const batch = (...operations: object[]) => ({ docId: 'D', operations });
  for (const create of [false, true])
    for (const editEnabled of [false, true])
      for (const removeEnabled of [false, true]) {
        const grants = { create, edit: editEnabled, delete: removeEnabled };
        for (const [op, allowed] of [
          [shape, create],
          [edit, editEnabled],
          [link, editEnabled],
          [remove, removeEnabled],
        ] as const)
          expect(!!parseCall('batch_canvas', batch(op), grants)).toBe(allowed);
        expect(
          !!parseCall('batch_canvas', batch(shape, edit, link, remove), grants)
        ).toBe(create && editEnabled && removeEnabled);
        const item = discover(grants, false, 'canvas').results[0].tools.find(
          t => typeof t !== 'string' && t.name === 'batch_canvas'
        );
        expect(!!item).toBe(create || editEnabled || removeEnabled);
        if (item && typeof item !== 'string')
          expect(parseCall(item.name, item.example, grants)).toBeDefined();
      }
});

it('requires the union of grants for multi-page previews and writes', () => {
  const name = 'batch_documents';
  const batches = [
    {
      operationId: 'a',
      docId: 'A',
      tool: 'batch_blocks',
      operations: [{ blockId: 'line', expectedText: 'old', text: 'new' }],
    },
    {
      operationId: 'b',
      docId: 'B',
      tool: 'batch_canvas',
      operations: [
        {
          kind: 'shape',
          shape: 'rect',
          key: 'S',
          bounds: { x: 0, y: 0, width: 150, height: 50 },
        },
        { kind: 'delete', elementId: 'old' },
      ],
    },
  ];
  for (const grants of [
    read,
    create,
    { ...read, delete: true },
    { ...create, edit: true },
    { ...create, delete: true },
    { ...read, edit: true, delete: true },
  ]) {
    expect(parseCall(name, { batches }, grants)).toBeUndefined();
    expect(
      parseCall(name, { batches, preview: false }, grants)
    ).toBeUndefined();
    const tool = discover(grants, false, 'workspace').results[0].tools.find(
      t => typeof t !== 'string' && t.name === name
    );
    expect(!!tool).toBe(grants !== read);
    if (tool && typeof tool !== 'string') {
      expect(parseCall(name, tool.example, grants)).toBeDefined();
      expect(tool).toHaveProperty('errors.PARTIAL_COMMIT');
    }
  }
  expect(
    parseCall(name, { batches }, { create: true, edit: true, delete: true })
      ?.requiredGrants
  ).toEqual(['edit', 'create', 'delete']);
});

it('accepts placement geometry and limits grid spacing and rotation', () => {
  const edit = { ...read, edit: true };
  const layout = (gridStep: number) =>
    parseCall(
      'layout_canvas',
      { docId: 'D', mode: 'grid', elementIds: ['a'], gridStep },
      edit
    );
  expect(layout(4)).toBeDefined();
  expect(layout(256)).toBeDefined();
  expect(layout(0)).toBeUndefined();
  expect(layout(2.5)).toBeUndefined();
  const shape = (rotate: number) =>
    parseCall(
      'batch_canvas',
      {
        docId: 'D',
        operations: [
          {
            kind: 'shape',
            shape: 'rect',
            key: 'A',
            bounds: { x: -25, y: 10, width: 42, height: 60 },
            rotate,
          },
        ],
      },
      create
    );
  expect(shape(90)).toBeDefined();
  expect(shape(361)).toBeUndefined();
});
