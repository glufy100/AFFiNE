import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

import { cleanupElectronApp, test } from '@affine-test/kit/electron';
import { getPageByTitle } from '@affine-test/kit/utils/page-logic';
import { clickSideBarAllPageButton } from '@affine-test/kit/utils/sidebar';
import { createLocalWorkspace } from '@affine-test/kit/utils/workspace';
import { expect, type Locator, type Page } from '@playwright/test';
import { _electron as electron, type ElectronApplication } from 'playwright';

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
    expect(
      result.isError,
      result.isError ? name + ' ' + result.content[0].text : name
    ).toBe(false);
    return JSON.parse(result.content[0].text);
  }
  const names = async () =>
    (await rpc('tools/list')).tools.map((t: { name: string }) => t.name);
  return { rpc, call, names, close: () => child.stdin.end() };
}

async function openLocalPanel(page: Page) {
  await page.getByTestId('slider-bar-workspace-setting-button').click();
  await page.getByTestId('workspace-setting:integrations').click();
  await page
    .getByText(/^(Local MCP|MCP local)$/i)
    .first()
    .click();
  const panel = page.getByTestId('local-mcp-panel');
  await expect(panel).toBeVisible();
  return panel;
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
  const panel = await openLocalPanel(page);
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
test('MCP validates and undoes batches, projects a database and shares one chart across views', async ({
  page,
  electronApp,
}, testInfo) => {
  await withBridge(
    page,
    electronApp,
    async ({ rpc, call, names }, switches) => {
      for (const i of [1, 2, 3]) await switches.nth(i).click();
      await expect.poll(names).toContain('undo_change');
      const { docId: sourceDocId } = await call('create_document', {
        title: 'Sales data',
        text: 'Orders',
      });
      const { docId } = await call('create_document', {
        title: 'Dashboard',
        text: 'Results',
      });
      await call('import_csv', {
        docId: sourceDocId,
        csv: 'Month;Sales;Cost\nJan;12;20\nFeb;14;16',
      });
      const { databaseId, fields, rowIds } = await call('create_database', {
        docId: sourceDocId,
        title: 'Inventory',
        columns: [{ name: 'Status', type: 'rich-text' }],
        rows: [{ title: 'Stock', values: ['Ready'] }],
      });
      const operations = [
        { kind: 'link', sourceDocId, sourceRange: 'A1:C3', range: 'A1:C3' },
        {
          kind: 'link',
          sourceDocId,
          databaseId,
          columns: [fields[0]],
          range: 'A6:A9',
        },
        { kind: 'resize', axis: 'column', at: 'A1', pixels: 170 },
        { kind: 'resize', axis: 'row', at: 'A1', pixels: 48 },
        { kind: 'merge', range: 'A5:B5' },
        {
          kind: 'rule',
          rule: {
            kind: 'format',
            range: 'B2:B3',
            operator: 'greater',
            value: '10',
            background: '#aaffcc',
          },
        },
        {
          kind: 'rule',
          rule: { kind: 'validation', range: 'C6:C8', operator: 'number' },
        },
        {
          kind: 'cells',
          cells: [
            { cell: 'A5', value: 'Inventory' },
            { cell: 'C6', value: 1 },
            { cell: 'C7', value: 3 },
            { cell: 'C4', value: '=SUM(B2:B3)' },
          ],
        },
      ];
      const batch = { docId, operations };
      const preview = await call('batch_spreadsheet', {
        ...batch,
        preview: true,
      });
      await call('batch_spreadsheet', {
        ...batch,
        expectedRevision: preview.revision,
      });
      const read = async () =>
        call('read_spreadsheet', { docId, range: 'A1:C7' });
      const first = await read();
      expect(first.cells[11].value).toBe('26');
      expect(first.cells[18].value).toBe('Ready');
      for (const cell of ['A1', 'C6']) {
        const bad = await rpc('tools/call', {
          name: 'batch_spreadsheet',
          arguments: {
            docId,
            operations: [
              {
                kind: 'cells',
                cells: [
                  { cell: 'A4', value: 5 },
                  { cell, value: 'bad' },
                ],
              },
            ],
          },
        });
        expect(bad.isError).toBe(true);
        expect((await read()).cells[9].value).toBe('');
      }
      await call('batch_spreadsheet', {
        docId,
        operations: [
          { kind: 'cells', cells: [{ cell: 'C6', value: 2 }] },
          { kind: 'merge', range: 'D5:E5' },
        ],
      });
      expect(
        (
          await rpc('tools/call', {
            name: 'write_cells',
            arguments: {
              docId,
              expectedRevision: first.revision,
              cells: [{ cell: 'C6', value: 9 }],
            },
          })
        ).isError
      ).toBe(true);
      const history = await call('list_history', {});
      const last = history.results.find(
        (item: { undoable: boolean }) => item.undoable
      );
      await call('undo_change', { docId, changeId: last.changeId });
      expect((await read()).cells[17].value).toBe('1');
      const { chartId } = await call('create_chart', {
        docId,
        placement: 'spreadsheet',
        bounds: { x: 120, y: 310, width: 440, height: 270 },
        type: 'line',
        title: 'Live sales',
        source: {
          kind: 'sheet',
          sourceDocId,
          x: 'A2:A3',
          series: [
            { name: 'Sales', y: 'B2:B3' },
            { name: 'Cost', y: 'C2:C3' },
          ],
        },
      });
      for (const placement of ['note', 'canvas']) {
        const ref = await call('reference_chart', {
          docId,
          chartId,
          placement,
        });
        expect(ref.sharedChartId).toBe(chartId);
      }
      expect((await call('audit_document', { docId })).issues).toEqual([]);
      await page.keyboard.press('Escape');
      await clickSideBarAllPageButton(page);
      await getPageByTitle(page, 'Dashboard').click();
      const chart = page
        .locator('affine-page-root')
        .getByRole('group', { name: 'Live sales' });
      await expect(chart).toContainText('12');
      await call('write_cells', {
        docId: sourceDocId,
        cells: [{ cell: 'B2', value: 79 }],
      });
      await expect(chart).toContainText('79');
      await page.screenshot({
        scale: 'css',
        path: testInfo.outputPath('chart.png'),
      });
      const charts = (await call('list_charts', { docId })).results;
      expect(charts).toHaveLength(3);
      for (const c of charts) expect(JSON.stringify(c.points)).toContain('79');
      await page.getByTestId('switch-spreadsheet-mode-button').click();
      await expect(page.locator('[data-address="B2"]')).toHaveCSS(
        'background-color',
        'rgb(170, 255, 204)'
      );
      await expect(page.locator('[data-address="C4"]')).toHaveText('93');
      await call('update_database_cell', {
        docId: sourceDocId,
        databaseId,
        columnId: fields[0],
        rowId: rowIds[0],
        value: 'Sold',
      });
      await expect(page.locator('[data-address="A7"]')).toHaveText('Sold');
      await page.screenshot({
        scale: 'css',
        path: testInfo.outputPath('dashboard.png'),
      });
      const grid = page.getByRole('region', { name: 'Document spreadsheet' });
      await expect(
        grid.getByRole('group', { name: 'Live sales' })
      ).toContainText('79');
      await call('batch_spreadsheet', {
        docId,
        operations: [
          {
            kind: 'rule',
            rule: {
              kind: 'filter',
              range: 'B2:B3',
              operator: 'greater',
              value: '50',
            },
          },
        ],
      });
      await expect(grid.locator('[data-address="B3"]')).toHaveCount(0);
      await page
        .getByTestId('sheet-header-actions')
        .getByRole('button', { name: 'Clear filters' })
        .click();
      await expect(grid.locator('[data-address="B3"]')).toHaveText('14');
      const editable = grid.locator('[data-address="C6"]');
      await editable.dblclick();
      await page.keyboard.type('77');
      await call('write_cells', { docId, cells: [{ cell: 'C6', value: 42 }] });
      await page.keyboard.press('Enter');
      await expect(editable).toHaveText('42');
      await page.getByTestId('switch-edgeless-mode-button').click();
      await expect(
        page
          .locator('affine-edgeless-root')
          .getByRole('group', { name: 'Live sales' })
          .first()
      ).toContainText('79');
      await clickSideBarAllPageButton(page);
      await getPageByTitle(page, 'Dashboard').click();
      await page.getByTestId('switch-spreadsheet-mode-button').click();
      await expect(grid.locator('[data-address="C4"]')).toHaveText('93');
      await call('trash_document', {
        docId: sourceDocId,
        expectedTitle: 'Sales data',
      });
      await expect(grid.locator('[data-address="B2"]')).toHaveText('#REF!');
      expect((await call('audit_document', { docId })).total).toBeGreaterThan(
        0
      );
    }
  );
});

test('MCP lays out and exports the rendered Edgeless diagram', async ({
  page,
  electronApp,
}, testInfo) => {
  await withBridge(page, electronApp, async ({ call, names }, switches) => {
    for (const i of [1, 2]) await switches.nth(i).click();
    await expect.poll(names).toContain('update_connector');
    const { docId } = await call('create_document', {
      title: 'Network',
      text: 'Devices',
      mode: 'edgeless',
    });
    const add = async (x: number, text: string) =>
      (
        await call('add_canvas_element', {
          docId,
          kind: 'rect',
          bounds: { x, y: 280, width: 170, height: 90 },
          text,
          icon: '✦',
          fill: '#e5efff',
          stroke: '#3061bf',
          fontSize: 18,
          borderWidth: 3,
          borderStyle: 'dash',
        })
      ).elementId;
    const from = await add(10, 'Source'),
      to = await add(62, 'Target');
    const { elementId } = await call('connect_elements', {
      docId,
      from,
      to,
      arrows: 'none',
      fromAnchor: [1, 0.5],
      toAnchor: [0, 0.5],
      label: 'Sync',
      width: 3,
      arrowSize: 14,
    });
    const preview = await call('layout_canvas', {
      docId,
      preview: true,
      gap: 200,
    });
    expect(preview.before.overlaps).toBe(1);
    expect(preview.after.overlaps).toBe(0);
    await call('layout_canvas', {
      docId,
      gap: 200,
      expectedRevision: preview.revision,
    });
    await call('update_connector', {
      docId,
      elementId,
      arrows: 'both',
      waypoints: [
        [235, 325],
        [235, 425],
        [325, 425],
        [325, 325],
      ],
    });
    const connector = (await call('list_canvas', { docId })).results.find(
      (r: { id: string }) => r.id === elementId
    );
    expect(connector.waypoints).toHaveLength(4);
    expect(connector.arrowSize).toBe(14);
    await page.keyboard.press('Escape');
    await clickSideBarAllPageButton(page);
    await getPageByTitle(page, 'Network').click();
    await expect(page.locator('affine-edgeless-root')).toBeVisible();
    await expect(page.getByTestId('title-edit-button')).toHaveText('Network');
    await page.screenshot({
      scale: 'css',
      path: testInfo.outputPath('diagram.png'),
    });
    for (const format of ['png', 'svg']) {
      const exportFile = await call('export_canvas', {
        docId,
        format,
        ...(format === 'png'
          ? { bounds: { x: -20, y: 230, width: 620, height: 260 } }
          : {}),
      });
      const bytes = Buffer.from(exportFile.data, 'base64');
      expect(bytes.length).toBeGreaterThan(500);
      expect(bytes.subarray(0, 8).toString()).toContain(
        format === 'png' ? 'PNG' : '<svg'
      );
      await testInfo.attach('diagram.' + format, {
        body: bytes,
        contentType: exportFile.mime,
      });
    }
  });
});

test('MCP renders a closed page and atomically routes and undoes a diagram', async ({
  page,
  electronApp,
}, info) => {
  await withBridge(
    page,
    electronApp,
    async ({ rpc, call, names }, switches) => {
      for (const i of [1, 2, 3]) await switches.nth(i).click();
      await expect.poll(names).toContain('undo_change');
      const { docId } = await call('create_document', {
        title: 'Offline renderer',
        text: 'Fictional page',
      });
      const ops = [
        {
          kind: 'shape',
          shape: 'rect',
          key: 'a',
          text: 'Server',
          bounds: { x: 950, y: 50, width: 180, height: 80 },
        },
        {
          kind: 'shape',
          shape: 'ellipse',
          key: 'b',
          text: 'Client',
          bounds: { x: 990, y: 50, width: 180, height: 80 },
        },
        {
          kind: 'connector',
          key: 'ab',
          from: 'a',
          to: 'b',
          label: 'Sync',
          waypoints: [[0, 900]],
        },
      ];
      const preview = await call('batch_canvas', { docId, operations: ops });
      expect(preview.preview).toBe(true);
      const request = {
        docId,
        preview: false,
        expectedRevision: preview.revision,
        operations: ops,
      };
      const bad = await rpc('tools/call', {
        name: 'batch_canvas',
        arguments: {
          ...request,
          operations: [
            ...ops,
            { kind: 'connector', key: 'bad', from: 'a', to: 'missing' },
          ],
        },
      });
      expect(bad.structuredContent.error.code).toBe('INVALID_ENDPOINT');
      const initial = await call('list_canvas', { docId });
      expect(initial.revision).toBe(preview.revision);
      const applied = await call('batch_canvas', request);
      expect((await call('list_canvas', { docId })).revision).toBe(
        applied.revision
      );
      const { results } = await call('list_history', {});
      expect(results[0]).toMatchObject({
        tool: 'batch_canvas',
        undoable: true,
      });
      await call('undo_change', { docId, changeId: results[0].changeId });
      const undone = await call('list_canvas', { docId });
      expect(undone.results).toEqual(initial.results);
      await call('batch_canvas', {
        ...request,
        expectedRevision: undone.revision,
      });
      const layout = await call('layout_canvas', {
        docId,
        direction: 'down',
        preview: true,
      });
      expect(layout.routes[0].waypoints).not.toContainEqual([0, 900]);
      expect(layout.routes[0].source.position).toEqual([0.5, 1]);
      await call('layout_canvas', {
        docId,
        direction: 'down',
        expectedRevision: layout.revision,
      });
      const before = page.url();
      const revision = (await call('list_canvas', { docId })).revision;
      for (const format of ['png', 'svg']) {
        const result = await rpc('tools/call', {
          name: 'export_canvas',
          arguments: { docId, format },
        });
        expect(result.isError, result.content[0].text.slice(0, 240)).toBe(
          false
        );
        expect(result.content[1]).toMatchObject({
          type: 'image',
          mimeType: 'image/png',
        });
        const png = Buffer.from(result.content[1].data, 'base64');
        expect(png.toString('ascii', 1, 4)).toBe('PNG');
        await (
          await import('node:fs/promises')
        ).writeFile(info.outputPath('rendered-' + format + '.png'), png);
        await info.attach('closed-' + format + '.png', {
          body: png,
          contentType: 'image/png',
        });
        expect(JSON.parse(result.content[0].text).mime).toBe(
          format === 'png' ? 'image/png' : 'image/svg+xml'
        );
        expect(page.url()).toBe(before);
        expect((await call('list_canvas', { docId })).revision).toBe(revision);
        await expect(page.locator('.mcp-edgeless-preview')).toHaveCount(0);
      }
    }
  );
});

test('MCP shares chart definitions across pages and keeps the owner protected', async ({
  page,
  electronApp,
}, info) => {
  await withBridge(
    page,
    electronApp,
    async ({ call, rpc, names }, switches) => {
      for (const i of [1, 2, 3]) await switches.nth(i).click();
      await expect.poll(names).toContain('undo_change');
      const { docId: sourceDocId } = await call('create_document', {
        title: 'Fictional sales',
        text: 'Test',
      });
      const { docId } = await call('create_document', {
        title: 'Shared charts',
        text: 'Test',
      });
      await call('write_cells', {
        docId: sourceDocId,
        cells: [
          { cell: 'A1', value: 'Jan' },
          { cell: 'B1', value: 42 },
          { cell: 'C1', value: 52 },
        ],
      });
      const source = {
        kind: 'sheet',
        x: 'A1',
        series: [
          { name: 'Sales', y: 'B1' },
          { name: 'Cost', y: 'C1' },
        ],
      };
      const { chartId } = await call('create_chart', {
        docId: sourceDocId,
        title: 'Initial',
        type: 'line',
        source,
        placement: 'spreadsheet',
      });
      for (const placement of ['spreadsheet', 'note', 'canvas']) {
        await call('reference_chart', {
          docId,
          sourceDocId,
          chartId,
          placement,
          bounds: { x: 920, y: 200, width: 490, height: 270 },
        });
      }
      const read = async () => (await call('list_charts', { docId })).results;
      expect(await read()).toHaveLength(3);
      const del = await rpc('tools/call', {
        name: 'delete_chart',
        arguments: { docId: sourceDocId, chartId },
      });
      expect(del.structuredContent.error.code).toBe('IN_USE');
      await page.keyboard.press('Escape');
      await clickSideBarAllPageButton(page);
      await getPageByTitle(page, 'Shared charts').click();
      const note = page.locator('affine-page-root');
      await expect(note.getByRole('group', { name: 'Initial' })).toContainText(
        '42'
      );
      await call('update_chart', {
        docId: sourceDocId,
        chartId,
        title: 'Regional results',
        type: 'bar',
        source,
        style: { palette: 'green' },
      });
      await call('write_cells', {
        docId: sourceDocId,
        cells: [{ cell: 'B1', value: 87 }],
      });
      for (const chart of await read()) {
        expect(chart.source.options).toMatchObject({
          title: 'Regional results',
          type: 'bar',
          style: { palette: 'green' },
          sourceDocId,
        });
        expect(chart.points.map((p: { value: number }) => p.value)).toEqual([
          87, 52,
        ]);
      }
      await expect(
        note.getByRole('group', { name: 'Regional results' })
      ).toContainText('87');
      await page.screenshot({
        path: info.outputPath('shared.png'),
        scale: 'css',
      });
      await page.getByTestId('switch-spreadsheet-mode-button').click();
      const sheet = page.getByRole('region', { name: 'Document spreadsheet' });
      await expect(
        sheet.getByRole('group', { name: 'Regional results' })
      ).toContainText('87');
      await page.getByTestId('switch-edgeless-mode-button').click();
      const canvas = page.locator('affine-edgeless-root');
      await expect(
        canvas.getByRole('group', { name: 'Regional results' }).first()
      ).toContainText('87');
      const third = (
        await call('create_document', {
          title: 'Fictional third source',
          text: 'Input',
        })
      ).docId;
      await call('write_cells', {
        docId: third,
        cells: [
          { cell: 'A1', value: 'Feb' },
          { cell: 'B1', value: 88 },
          { cell: 'C1', value: 54 },
        ],
      });
      await call('update_chart', {
        docId: sourceDocId,
        chartId,
        title: 'New source',
        type: 'line',
        source: { ...source, sourceDocId: third },
      });
      await expect(
        canvas.getByRole('group', { name: 'New source' }).first()
      ).toContainText('88');
      await call('write_cells', {
        docId: third,
        cells: [{ cell: 'B1', value: 99 }],
      });
      await expect(
        canvas.getByRole('group', { name: 'New source' }).first()
      ).toContainText('99');
      for (const chart of await read()) expect(chart.points[0].value).toBe(99);
      const own = await call('create_chart', {
        docId: sourceDocId,
        title: 'Stand-alone',
        type: 'bar',
        source: { kind: 'own', rows: [{ x: 'One', y: 123 }] },
      });
      const placed = await call('reference_chart', {
        docId,
        sourceDocId,
        chartId: own.chartId,
        placement: 'note',
      });
      await call('update_chart', {
        docId: sourceDocId,
        chartId: own.chartId,
        title: 'Stand-alone 2',
        type: 'bar',
        source: { kind: 'own', rows: [{ x: 'One', y: 321 }] },
      });
      expect(
        (await read()).find(
          (v: { chartId: string }) => v.chartId === placed.chartId
        ).points[0].value
      ).toBe(321);
    }
  );
});

test('MCP restores exact grants on restart and stays disabled after a manual stop', async ({
  electronApp,
  page,
  appInfo,
}) => {
  const profile = await electronApp.evaluate(({ app }) =>
    app.getPath('userData')
  );
  const root = join(profile, 'local-mcp');
  await withBridge(page, electronApp, async ({ names }, switches) => {
    await switches.nth(2).click();
    await expect.poll(names).toContain('write_cells');
    expect(await names()).not.toContain('create_document');
  });
  const endpoint = join(root, (await readdir(root))[0]);
  const session = join(endpoint, 'session.json');
  expect(appInfo.appPath).toContain('e2e-dist-');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('local-mcp-panel')).toBeHidden();
  await cleanupElectronApp(electronApp);
  expect(existsSync(session)).toBe(false);
  for (const enabled of [true, false]) {
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const restarted = await electron.launch({
      args: [appInfo.appPath],
      cwd: appInfo.appPath,
      colorScheme: 'light',
      env: {
        ...env,
        SKIP_ONBOARDING: '1',
        AFFINE_E2E: '1',
        AFFINE_DISABLE_UPDATES: '1',
      },
    });
    try {
      expect(
        await restarted.evaluate(({ app }) => app.getPath('userData'))
      ).toBe(profile);
      let editor: Page | undefined;
      await expect
        .poll(
          async () => {
            const pages = new Set([
              ...restarted.windows(),
              ...restarted.context().pages(),
            ]);
            for (const p of pages) {
              if (
                !enabled &&
                !p.isClosed() &&
                (await p.getByTestId('workspace-card').first().isVisible())
              ) {
                expect(existsSync(session)).toBe(false);
                await p.getByTestId('workspace-card').first().click();
                return false;
              }
              if (
                !p.isClosed() &&
                (await p
                  .getByTestId('slider-bar-workspace-setting-button')
                  .count())
              ) {
                editor = p;
                return true;
              }
            }
            return false;
          },
          { timeout: 25000 }
        )
        .toBe(true);
      if (!editor) throw new Error('Editor unavailable');
      if (enabled) {
        await expect.poll(() => existsSync(session)).toBe(true);
        const bridge = connect(join(endpoint, 'client.cjs'));
        try {
          await bridge.rpc('initialize', {
            protocolVersion: '2025-11-25',
            capabilities: {},
            clientInfo: { name: 'test', version: '1' },
          });
          const status = await bridge.call('workspace_status', {});
          expect(status.permissions).toEqual({
            read: true,
            create: false,
            edit: true,
            delete: false,
          });
          expect(status.workspace.sync.state).toBe('local');
        } finally {
          bridge.close();
        }
      }
      const panel = await openLocalPanel(editor);
      await expect(panel.locator('label')).toHaveCount(enabled ? 4 : 1);
      if (enabled) await panel.locator('label').first().click();
      await expect.poll(() => existsSync(session)).toBe(false);
      expect(existsSync(join(endpoint, 'preferences.json'))).toBe(false);
    } finally {
      await cleanupElectronApp(restarted);
    }
  }
});

test('MCP never inherits grants or document access in a second local workspace', async ({
  page,
  electronApp,
}) => {
  const root = join(
    await electronApp.evaluate(({ app }) => app.getPath('userData')),
    'local-mcp'
  );
  let other = '',
    workspaceId = '';
  await withBridge(page, electronApp, async ({ call, names }, switches) => {
    await switches.nth(1).click();
    await expect.poll(names).toContain('create_document');
    workspaceId = (await call('workspace_status', {})).workspace.workspaceId;
    other = (
      await call('create_document', {
        title: 'Fictional first workspace',
        text: 'Dummy content',
      })
    ).docId;
  });
  const [one] = await readdir(root);
  await page.keyboard.press('Escape');
  await createLocalWorkspace({ name: 'Temporary workspace B' }, page);
  const panel = await openLocalPanel(page);
  await expect(panel.locator('label')).toHaveCount(1);
  await panel.locator('label').first().click();
  await expect(panel.getByTestId('local-mcp-command')).toBeVisible();
  const two = (await readdir(root)).find(key => key !== one);
  if (!two) throw new Error('Expected a separate endpoint');
  const bridge = connect(join(root, two, 'client.cjs'));
  try {
    await bridge.rpc('initialize', {
      protocolVersion: '2025-11-25',
      capabilities: {},
      clientInfo: { name: 'test', version: '1' },
    });
    const status = await bridge.call('workspace_status', {});
    expect(status.workspace.workspaceId).not.toBe(workspaceId);
    expect(status.permissions).toEqual({
      read: true,
      create: false,
      edit: false,
      delete: false,
    });
    expect(
      (
        await bridge.rpc('tools/call', {
          name: 'read_document',
          arguments: { docId: other },
        })
      ).isError
    ).toBe(true);
    expect(
      (
        await bridge.call('discover_tools', { domain: 'canvas' })
      ).results[0].tools.map((t: { name: string }) => t.name)
    ).not.toContain('batch_canvas');
  } finally {
    bridge.close();
  }
});

test('MCP distinguishes cell errors, paginates matches and protects organization items', async ({
  electronApp,
  page,
}) => {
  await withBridge(page, electronApp, async ({ names, call, rpc }, toggles) => {
    for (const i of [1, 2, 3]) await toggles.nth(i).click();
    await expect.poll(names).toContain('delete_tag');
    const { docId } = await call('create_document', {
      title: 'Fictional data',
      text: 'Fictional text',
    });
    const deny = async (name: string, args: object, code: string) => {
      const error = await rpc('tools/call', { name, arguments: args });
      expect(
        error.isError,
        name + JSON.stringify(error.content).slice(0, 200)
      ).toBe(true);
      expect(error.structuredContent.error.code).toBe(code);
    };
    const source = await call('create_document', {
      title: 'Fictional source',
      text: 'Data',
    });
    await call('write_cells', {
      docId: source.docId,
      cells: [{ cell: 'A1', value: 1 }],
    });
    await call('batch_spreadsheet', {
      docId,
      operations: [
        { kind: 'merge', range: 'A1:B1' },
        {
          kind: 'rule',
          rule: { kind: 'validation', range: 'B2:B4', operator: 'number' },
        },
        {
          kind: 'link',
          sourceDocId: source.docId,
          range: 'C1:C1',
          sourceRange: 'A1:A1',
        },
      ],
    });
    for (const [cell, code] of [
      ['B1', 'CELL_LOCKED'],
      ['B2', 'CELL_VALIDATION'],
      ['C1', 'CELL_LINKED'],
      ['A0', 'CELL_INVALID'],
    ])
      await deny(
        'write_cells',
        { docId, cells: [{ cell, value: 'invalid' }] },
        code
      );
    for (const kind of ['tag', 'collection']) {
      const item = await call('create_' + kind, { name: 'Temporary' });
      const key = kind + 'Id';
      const target = { [key]: item[key] };
      await deny(
        'delete_' + kind,
        { ...target, expectedName: 'Wrong' },
        'NAME_MISMATCH'
      );
      await call('set_' + kind, { ...target, docId, enabled: true });
      await deny(
        'delete_' + kind,
        { ...target, expectedName: 'Temporary' },
        'IN_USE'
      );
      await call('set_' + kind, { ...target, docId, enabled: false });
      expect(
        await call('delete_' + kind, { ...target, expectedName: 'Temporary' })
      ).toMatchObject({ removed: true });
    }
    for (let i = 0; i < 12; i++)
      await call('create_document', {
        title: 'Fictional item ' + i,
        text: 'Only samples',
      });
    const result = await call('doc_search', { query: 'Fictional item' });
    expect(result.results).toHaveLength(10);
    expect(result.hasMore).toBe(true);
    const more = await call('doc_search', {
      query: 'Fictional item',
      offset: result.nextOffset,
    });
    expect(more.results).toHaveLength(2);
    expect(more.hasMore).toBe(false);
    expect(
      (await call('doc_search', { query: docId, match: 'id' })).results[0].title
    ).toBe('Fictional data');
  });
});
