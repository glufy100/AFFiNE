import test from 'ava';
import { Doc, encodeStateAsUpdate, Map as YMap, Text } from 'yjs';

import { workspaceDataTools } from '../../plugins/copilot/mcp/workspace-data';

function fixture() {
  const reads: string[] = [];
  const doc = new Doc();
  const map = doc.getMap('affine:spreadsheet');
  map.set('A1', 'Widgets');
  map.set('B1', '12');
  map.set('C1', '=SUM(B1;1)');
  map.set('A2', '+untrusted');
  map.set(
    'chart:one',
    JSON.stringify({ kind: 'range', options: { labels: 'A1', values: 'B1' } })
  );
  const blocks = doc.getMap('blocks');
  const block = (
    id: string,
    flavour: string,
    props: Record<string, unknown>
  ) => {
    const b = new YMap();
    blocks.set(id, b);
    b.set('sys:flavour', 'affine:' + flavour);
    for (const [key, value] of Object.entries(props))
      b.set('prop:' + key, value);
  };
  block('one', 'paragraph', { text: new Text('Text') });
  block('db', 'database', { columns: [], title: new Text('Table') });
  const children = doc.getArray<string>('dummy');
  children.push(['one']);
  const db = blocks.get('db') as YMap<unknown>;
  db.set('sys:children', children.clone());
  block('file', 'attachment', { name: 'one.txt', sourceId: 'do-not-return' });
  const bin = encodeStateAsUpdate(doc);
  doc.destroy();
  const source: Parameters<typeof workspaceDataTools>[0] = {
    async listWorkspaceDocIds() {
      return ['d', 'private'];
    },
    async getDoc(spaceId, docId) {
      reads.push(docId);
      return { spaceId, docId, bin, timestamp: 1 };
    },
    async getDocMarkdown(_, docId) {
      reads.push(docId);
      return {
        markdown: 'Text',
        title: 'Note',
        revision: 'a',
        knownUnsupportedBlocks: [],
        unknownBlocks: [],
      };
    },
    async getDocCanvas(_, docId) {
      reads.push(docId);
      return {
        version: 1,
        docId,
        revision: 'a',
        title: 'Note',
        blocks: [],
        elements: [],
        counts: {},
        warnings: [],
      };
    },
  };
  const tools = workspaceDataTools(source, 'ws', async id => id === 'd');
  const run = async (
    name: string,
    args: Record<string, unknown>,
    signal = new AbortController().signal
  ) => {
    const tool = tools.find(t => t.name === name);
    if (!tool) throw new Error('Missing tool');
    const r = await tool.execute(args, { signal });
    return r.isError ? null : JSON.parse(r.content[0].text);
  };
  return { run, reads, tools };
}

test('server filters inaccessible and trashed pages before touching document storage', async t => {
  const { run, reads, tools } = fixture();
  for (const tool of tools) {
    if (tool.name === 'list_documents') continue;
    for (const docId of ['private', 'trashed']) {
      const args = {
        docId,
        ...(tool.name === 'read_spreadsheet' || tool.name === 'export_csv'
          ? { range: 'A1' }
          : {}),
        ...(tool.name === 'read_database' ? { databaseId: 'db' } : {}),
        ...(tool.name === 'search_data' ? { query: 'Widgets' } : {}),
        ...(tool.name === 'export_document' ? { format: 'markdown' } : {}),
      };
      t.is(await run(tool.name, args), null);
    }
  }
  t.is(await run('list_blocks', { docId: 'd', workspaceId: 'other' }), null);
  t.is(await run('list_blocks', { docId: 'd' }, AbortSignal.abort()), null);
  t.deepEqual(reads, []);
  t.deepEqual((await run('list_documents', {})).results, [
    { docId: 'd', title: 'Note' },
  ]);
  t.deepEqual(reads, ['d']);
});
test('workspace MCP resolves formulas and safely encodes CSV from persisted Yjs data', async t => {
  const { run } = fixture();
  const read = (name: string, args = {}) => run(name, { docId: 'd', ...args });
  const result = await read('read_spreadsheet', { range: 'A1:C1' });
  t.is(result.cells[2].value, '13');
  t.is(await read('read_spreadsheet', { range: 'A1:XFD1' }), null);
  t.is((await read('export_csv', { range: 'A2' })).csv, '"\'+untrusted"');
  t.is((await read('list_blocks')).results[0].text, 'Text');
  t.is((await read('list_charts')).results[0].chartId, 'chart:one');
  t.is((await read('list_chart_sources')).results[0].title, 'Table');
  t.is(
    (await read('read_database', { databaseId: 'db' })).rows[0].title,
    'Text'
  );
  t.is((await read('list_attachments')).results[0].name, 'one.txt');
  t.false(
    JSON.stringify(await read('list_attachments')).includes('do-not-return')
  );
  t.is((await read('search_data', { query: 'widgets' })).results[0].cell, 'A1');
  t.deepEqual((await read('list_canvas')).results, []);
  t.is((await read('export_document', { format: 'markdown' })).text, 'Text');
});
