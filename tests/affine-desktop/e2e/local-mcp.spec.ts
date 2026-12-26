import { spawn } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

import { test } from '@affine-test/kit/electron';
import { expect, type Locator, type Page } from '@playwright/test';
import type { ElectronApplication } from 'playwright';

// Exercise the same stdio bridge a desktop client registers, without
// touching a real Codex installation or persisting an access token.
function connect(client: string) {
  const child = spawn(process.execPath, [client], {
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const lines = createInterface({ input: child.stdout })[
    Symbol.asyncIterator
  ]();
  let id = 0;
  async function rpc(method: string, params: object = {}) {
    child.stdin.write(
      JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) + '\n'
    );
    const line = await lines.next();
    if (line.done) throw new Error('Local MCP client exited');
    const response = JSON.parse(line.value);
    expect(response.id).toBe(id);
    expect(response.error).toBeUndefined();
    return response.result;
  }
  async function call(name: string, args: object) {
    const result = await rpc('tools/call', { name, arguments: args });
    expect(result.isError, name).toBe(false);
    return JSON.parse(result.content[0].text);
  }
  const names = async () =>
    (await rpc('tools/list')).tools.map((t: { name: string }) => t.name);
  return { rpc, call, names, close: () => child.stdin.end() };
}

async function withBridge(
  page: Page,
  electronApp: ElectronApplication,
  run: (
    bridge: ReturnType<typeof connect>,
    switches: Locator,
    panel: Locator
  ) => Promise<void>
) {
  const profile = await electronApp.evaluate(({ app }) =>
    app.getPath('userData')
  );
  // The Electron fixture assigns a new profile to each test.
  await page.getByTestId('slider-bar-workspace-setting-button').click();
  await page.getByTestId('workspace-setting:integrations').click();
  await page
    .getByText(/^(Local MCP|MCP local)$/i)
    .first()
    .click();
  const panel = page.getByTestId('local-mcp-panel');
  const switches = panel.locator('label');
  await switches.nth(0).click();
  await expect(panel.getByTestId('local-mcp-command')).toBeVisible();
  const root = join(profile, 'local-mcp');
  const entries = await readdir(root);
  expect(entries).toHaveLength(1);
  const bridge = connect(join(root, entries[0], 'client.cjs'));
  try {
    await bridge.rpc('initialize', {
      protocolVersion: '2025-11-25',
      capabilities: {},
      clientInfo: { name: 'test', version: '1' },
    });
    await run(bridge, switches, panel);
  } finally {
    bridge.close();
  }
}

test('local MCP respects live grants and updates linked charts only', async ({
  page,
  electronApp,
}) => {
  await withBridge(
    page,
    electronApp,
    async ({ rpc, call, names }, switches, panel) => {
      expect(await names()).not.toContain('write_cells');
      await switches.nth(1).click();
      await expect.poll(names).toContain('create_document');
      expect(await names()).not.toContain('trash_document');
      const { docId } = await call('create_document', {
        title: 'Comparison',
        text: 'Orders',
      });
      const write = {
        name: 'write_cells',
        arguments: {
          docId,
          cells: [{ cell: 'B2', value: 79, expected: '12' }],
        },
      };
      expect((await rpc('tools/call', write)).isError).toBe(true);
      await switches.nth(2).click();
      await expect.poll(names).toContain('write_cells');
      await call('import_csv', {
        docId,
        csv: 'Month;Sales;Cost\nJan;12;20\nFeb;14;16',
      });
      const own = await call('create_chart', {
        docId,
        title: 'Fixed',
        type: 'bar',
        source: { kind: 'own', rows: [{ x: 'Jan', y: 12 }] },
      });
      const linked = await call('create_chart', {
        docId,
        title: 'Linked',
        type: 'line',
        source: {
          kind: 'sheet',
          x: 'A2:A3',
          series: [
            { name: 'Sales', y: 'B2:B3' },
            { name: 'Cost', y: 'C2:C3' },
          ],
        },
      });
      const points = async () => {
        const { results } = await call('list_charts', { docId });
        return new Map<string, unknown>(
          results.map((c: { chartId: string; points: unknown }) => [
            c.chartId,
            c.points,
          ])
        );
      };
      const before = await points();
      expect(before.has(own.chartId)).toBe(true);
      await call(write.name, write.arguments);
      const after = await points();
      expect(after.get(own.chartId)).toEqual(before.get(own.chartId));
      expect(after.get(linked.chartId)).not.toEqual(before.get(linked.chartId));
      expect(JSON.stringify(after.get(linked.chartId))).toContain('79');
      const shapes = [];
      for (const x of [20, 200]) {
        const { elementId } = await call('add_canvas_element', {
          docId,
          kind: 'rect',
          bounds: { x, y: 50, width: 100, height: 90 },
        });
        shapes.push(elementId);
      }
      const group = await call('group_canvas', {
        docId,
        elementIds: shapes,
        title: 'Two shapes',
      });
      await call('ungroup_canvas', { docId, elementId: group.elementId });
      const canvas = await call('list_canvas', { docId });
      const ids = canvas.results.map((e: { id: string }) => e.id);
      expect(ids).toEqual(expect.arrayContaining(shapes));
      expect(ids).not.toContain(group.elementId);

      const attachment = await call('attach_file', {
        docId,
        name: 'sample.txt',
        mime: 'text/plain',
        data: Buffer.from('attachment marker').toString('base64'),
      });
      expect(
        (await call('search_data', { docId, query: 'marker' })).results
      ).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ blockId: attachment.blockId }),
        ])
      );

      await switches.nth(3).click();
      await expect.poll(names).toContain('undo_change');
      await call('insert_sheet_axis', { docId, axis: 'row', at: 'A1' });
      expect(
        (await call('read_spreadsheet', { docId, range: 'B3' })).cells[0].raw
      ).toBe('79');
      const history = await call('list_history', {});
      expect(history.results[0].undoable).toBe(true);
      await call('undo_change', {
        docId,
        changeId: history.results[0].changeId,
      });
      await switches.nth(2).click();
      await expect.poll(names).not.toContain('write_cells');
      const denied = await rpc('tools/call', {
        name: 'write_cells',
        arguments: { docId, cells: [{ cell: 'B2', value: 999 }] },
      });
      expect(denied.isError).toBe(true);
      expect(
        (await call('read_spreadsheet', { docId, range: 'B2' })).cells[0].raw
      ).toBe('79');
      await switches.nth(0).click();
      await expect(panel.getByTestId('local-mcp-command')).toBeHidden();
    }
  );
});

test('note edits preserve rich text, mentions and block hierarchy', async ({
  page,
  electronApp,
}) => {
  await withBridge(
    page,
    electronApp,
    async ({ call, rpc, names }, switches) => {
      await switches.nth(1).click();
      await switches.nth(2).click();
      await expect.poll(names).toContain('insert_page_mention');
      const { docId } = await call('create_document', {
        title: 'Handbook',
        text: 'Overview',
      });
      const target = await call('create_document', {
        title: 'Reference',
        text: 'Target',
      });
      const {
        blocks: [blockId, parentId],
      } = await call('add_blocks', {
        docId,
        blocks: [
          { kind: 'text', text: 'Open docs' },
          { kind: 'toggle', text: 'Details' },
        ],
      });
      const format = {
        docId,
        blockId,
        expectedText: 'Open docs',
        kind: 'h3',
        start: 5,
        end: 9,
        bold: true,
        underline: true,
        link: 'https://example.com/guide',
      };
      await call('format_block', format);
      const stale = await rpc('tools/call', {
        name: 'format_block',
        arguments: { ...format, expectedText: 'Earlier draft' },
      });
      expect(stale.isError).toBe(true);
      await call('insert_page_mention', {
        docId,
        blockId,
        targetDocId: target.docId,
        expectedText: 'Open docs',
      });
      await call('move_block', { docId, blockId, parentId });
      const cycle = await rpc('tools/call', {
        name: 'move_block',
        arguments: { docId, blockId: parentId, parentId: blockId },
      });
      expect(cycle.isError).toBe(true);
      const { results } = await call('list_blocks', { docId });
      expect(results).toContainEqual(
        expect.objectContaining({
          blockId,
          parentId,
          type: 'h3',
          marks: expect.arrayContaining([
            expect.objectContaining({
              start: 5,
              end: 9,
              link: format.link,
              bold: true,
              underline: true,
            }),
            expect.objectContaining({ targetDocId: target.docId }),
          ]),
        })
      );
    }
  );
});

test('the bridge exchanges office files and preserves database selections', async ({
  page,
  electronApp,
}) => {
  await withBridge(page, electronApp, async ({ call, names }, switches) => {
    await switches.nth(1).click();
    await switches.nth(2).click();
    await expect.poll(names).toContain('import_xlsx');
    const { docId } = await call('create_document', {
      title: 'Formats',
      text: 'Sample',
    });
    await call('import_document', {
      docId,
      format: 'markdown',
      data: '## Chapter\n- [x] café',
    });
    const markdown = await call('export_document', {
      docId,
      format: 'markdown',
    });
    expect(markdown.text).toContain('[x] café');
    const word = await call('export_document', { docId, format: 'docx' });
    await call('import_document', { docId, format: 'docx', data: word.data });
    expect(
      (await call('read_document', { docId })).text.match(/Chapter/g)
    ).toHaveLength(2);
    const pdf = await call('export_document', { docId, format: 'pdf' });
    const attachment = await call('import_document', {
      docId,
      format: 'pdf',
      data: pdf.data,
    });
    const preview = await call('read_attachment', {
      docId,
      blockId: attachment.blockId,
      page: 1,
    });
    expect(preview.pageCount).toBeGreaterThan(0);

    await call('import_csv', { docId, csv: 'Month;Sales\nJan;79' });
    const workbook = await call('export_xlsx', { docId, range: 'A1:B2' });
    await call('import_xlsx', { docId, data: workbook.data, origin: 'I7' });
    const { cells } = await call('read_spreadsheet', { docId, range: 'I8:J8' });
    expect(cells).toMatchObject([{ raw: 'Jan' }, { raw: '79' }]);

    const { databaseId, fields, rowIds } = await call('create_database', {
      docId,
      title: 'Links',
      columns: [
        { name: 'Topics', type: 'multi-select', options: ['red', 'green'] },
        { name: 'Links', type: 'rich-text' },
      ],
      rows: [
        { title: 'one', values: [['green'], 'ref'] },
        { title: 'two', values: [null, null] },
      ],
    });
    const field = { docId, databaseId, columnId: fields[0] };
    await call('add_database_option', {
      ...field,
      expectedName: 'Topics',
      name: 'blue',
    });
    await call('update_database_cell', {
      ...field,
      rowId: rowIds[0],
      value: ['green', 'blue'],
    });
    await call('link_database_rows', {
      docId,
      databaseId,
      columnId: fields[1],
      rowId: rowIds[0],
      targetDocId: docId,
      targetDatabaseId: databaseId,
      targetRowId: rowIds[1],
      expectedText: 'ref',
    });
    const { rows } = await call('read_database', { docId, databaseId });
    expect(rows[0].values[0]).toContain('blue');
    expect(rows[0].values[0]).toContain('green');
  });
});

test('quitting AFFiNE with an active bridge exits without a native crash', async ({
  page,
  electronApp,
}) => {
  await withBridge(page, electronApp, async ({ names }) => {
    expect(await names()).toContain('list_documents');
    const child = electronApp.process();
    await electronApp.evaluate(({ app }) => {
      // Return the evaluation result before closing the debugger connection.
      setTimeout(() => app.quit(), 50);
    });
    await expect
      .poll(() => child.exitCode ?? child.signalCode, { timeout: 10000 })
      .toBe(0);
  });
});
