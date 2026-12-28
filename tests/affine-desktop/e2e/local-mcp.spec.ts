import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

import { cleanupElectronApp, test } from '@affine-test/kit/electron';
import { locateEdgelessToolbar } from '@affine-test/kit/utils/editor';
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

async function applySheetBatch(
  call: ReturnType<typeof connect>['call'],
  args: object
) {
  const { revision } = await call('batch_spreadsheet', args);
  return call('batch_spreadsheet', {
    ...args,
    preview: false,
    expectedRevision: revision,
  });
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
        preview: false,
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
      await applySheetBatch(call, {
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
      const updated = await call('read_database', {
        docId: sourceDocId,
        databaseId,
      });
      expect(updated.rows[0].values[0]).toBe('Sold');
      await expect(page.locator('[data-address="A7"]')).toHaveText('Sold');
      await page.screenshot({
        scale: 'css',
        path: testInfo.outputPath('dashboard.png'),
      });
      const grid = page.getByRole('region', { name: 'Document spreadsheet' });
      await expect(
        grid.getByRole('group', { name: 'Live sales' })
      ).toContainText('79');
      await applySheetBatch(call, {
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
      preview: false,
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
        preview: false,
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
        await writeFile(info.outputPath('rendered-' + format + '.png'), png);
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
    await applySheetBatch(call, {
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

test('MCP full canvas export benchmark', async ({
  page,
  electronApp,
}, info) => {
  await withBridge(
    page,
    electronApp,
    async ({ call, rpc, names }, switches) => {
      await switches.nth(1).click();
      await expect.poll(names).toContain('batch_canvas');
      const { docId } = await call('create_document', {
        title: 'Fictional map',
        text: 'Overview & details <test>',
      });
      const operations: object[] = [];
      for (let i = 0; i < 24; i++) {
        operations.push({
          kind: 'shape',
          shape: i % 2 ? 'ellipse' : 'rect',
          key: 's' + i,
          text: 'Service ' + i,
          fill: '#E3EEFF',
          stroke: '#3061bf',
          bounds: {
            x: (i % 6) * 275 - 150,
            y: 240 + Math.floor(i / 6) * 140,
            width: 163,
            height: 74,
          },
        });
        if (i % 6)
          operations.push({
            kind: 'connector',
            key: 'l' + i,
            from: 's' + (i - 1),
            to: 's' + i,
            label: 'Link ' + i,
            arrows: 'both',
          });
      }
      const { revision } = await call('batch_canvas', { docId, operations });
      await call('batch_canvas', {
        docId,
        operations,
        preview: false,
        expectedRevision: revision,
      });
      await call('add_canvas_element', {
        docId,
        kind: 'frame',
        text: 'Map',
        bounds: { x: -182, y: 191, width: 1600, height: 612 },
      });
      await call('add_canvas_element', {
        docId,
        kind: 'note',
        text: 'Last note',
        bounds: { x: 930, y: 10, width: 205, height: 75 },
      });
      const before = await call('list_canvas', { docId });
      for (const [format, imageOnly] of [
        ['png', true],
        ['png', true],
        ['png', true],
        ['png', false],
        ['svg', false],
      ] as const) {
        const started = Date.now();
        const result = await rpc('tools/call', {
          name: 'export_canvas',
          arguments: { docId, format, imageOnly },
        });
        const elapsed = Date.now() - started;
        const meta = JSON.parse(result.content[0].text);
        console.log(
          'CANVAS_MS',
          format,
          imageOnly,
          elapsed,
          JSON.stringify(meta.area),
          meta.embeddedRaster,
          meta.error?.message
        );
        expect(result.isError, meta.error?.message).toBe(false);
        expect(result.content[1].mimeType).toBe('image/png');
        expect(meta.embeddedRaster).toBe(false);
        expect(meta.area.x).toBeLessThanOrEqual(-182);
        expect(meta.area.x + meta.area.width).toBeGreaterThanOrEqual(1418);
        expect(elapsed).toBeLessThan(8000);
        if (imageOnly) expect(meta.data).toBeUndefined();
        if (format === 'svg') {
          const xml = Buffer.from(meta.data, 'base64').toString();
          expect(xml).not.toMatch(/<image|data:image|foreignObject/i);
          expect(xml).toContain('Overview &amp; details &lt;test&gt;');
          expect(xml).toContain('Last note');
          expect(xml.match(/<ellipse /g)).toHaveLength(12);
          expect(xml.match(/<path /g)).toHaveLength(20);
          expect(xml).toContain('Link 23');
        }
        if (!imageOnly)
          await writeFile(
            info.outputPath('full.' + format),
            Buffer.from(meta.data, 'base64')
          );
        else
          await writeFile(
            info.outputPath('preview.png'),
            Buffer.from(result.content[1].data, 'base64')
          );
      }
      expect((await call('list_canvas', { docId })).revision).toBe(
        before.revision
      );
    }
  );
});

test('MCP edits an existing diagram atomically and can undo the entire batch', async ({
  page,
  electronApp,
}) => {
  await withBridge(
    page,
    electronApp,
    async ({ rpc, call, names }, switches) => {
      for (const i of [1, 2, 3]) await switches.nth(i).click();
      await expect.poll(names).toContain('undo_change');
      const { docId } = await call('create_document', {
        title: 'Fictional existing network',
        text: 'Diagram',
      });
      const add = async (x: number, text: string) =>
        (
          await call('add_canvas_element', {
            docId,
            kind: 'rect',
            text,
            bounds: { x, y: 200, width: 144, height: 68 },
          })
        ).elementId;
      const a = await add(10, 'Start'),
        b = await add(360, 'Middle'),
        c = await add(705, 'End');
      const ab = (
        await call('connect_elements', {
          docId,
          from: a,
          to: b,
          label: 'Original',
        })
      ).elementId;
      const bc = (await call('connect_elements', { docId, from: b, to: c }))
        .elementId;
      const list = () => call('list_canvas', { docId });
      const before = await list();
      const operations = [
        {
          kind: 'update_shape',
          elementId: a,
          text: 'New start',
          icon: '★',
          fontSize: 19,
          fill: '#fff1d1',
          borderWidth: 4,
          bounds: { x: -220, y: 80, width: 200, height: 84 },
        },
        {
          kind: 'update_connector',
          elementId: ab,
          label: 'New link',
          arrows: 'both',
          to: 'last',
          mode: 'straight',
          waypoints: [
            [0, 122],
            [0, 234],
          ],
        },
        {
          kind: 'connector',
          key: 'new-link',
          from: 'last',
          to: b,
          label: 'Existing ID',
        },
        {
          kind: 'shape',
          key: 'last',
          shape: 'ellipse',
          text: 'New node',
          bounds: { x: 50, y: 200, width: 140, height: 68 },
        },
        { kind: 'delete', elementId: c },
        { kind: 'delete', elementId: bc },
      ];
      const preview = await call('batch_canvas', { docId, operations });
      expect(preview.preview).toBe(true);
      expect((await list()).revision).toBe(before.revision);
      const apply = {
        docId,
        operations,
        expectedRevision: preview.revision,
        preview: false,
      };
      for (const [args, code] of [
        [{ ...apply, operations: operations.slice(0, -1) }, 'IN_USE'],
        [
          {
            ...apply,
            operations: [...operations, { kind: 'delete', elementId: a }],
          },
          'DUPLICATE_TARGET',
        ],
        [
          {
            ...apply,
            operations: [
              ...operations,
              { kind: 'update_shape', elementId: 'bad-id', text: 'Bad' },
            ],
          },
          'INVALID_TARGET',
        ],
        [{ ...apply, expectedRevision: 'stale' }, 'REVISION_CONFLICT'],
      ] as const) {
        const error = await rpc('tools/call', {
          name: 'batch_canvas',
          arguments: args,
        });
        expect(error.structuredContent?.error.code).toBe(code);
        expect((await list()).revision).toBe(before.revision);
      }
      const result = await call('batch_canvas', apply);
      const after = await list();
      expect(after.revision).toBe(result.revision);
      const find = (id: string) =>
        after.results.find((r: { id: string }) => r.id === id);
      const fresh = result.results[3].elementId;
      expect(find(a)).toMatchObject({
        text: '★ New start',
        fill: '#fff1d1',
        xywh: '[-220,80,200,84]',
        strokeWidth: 4,
      });
      expect(find(ab)).toMatchObject({
        from: { id: a },
        to: { id: fresh },
        text: 'New link',
        waypoints: [
          [0, 122],
          [0, 234],
        ],
      });
      expect(find(result.results[2].elementId)).toMatchObject({
        from: { id: fresh },
        to: { id: b },
      });
      expect(find(bc)).toBeUndefined();
      expect(find(c)).toBeUndefined();
      const change = (await call('list_history', {})).results[0];
      expect(change).toMatchObject({ tool: 'batch_canvas', undoable: true });
      await call('undo_change', { docId, changeId: change.changeId });
      const restored = await list();
      expect(restored.results).toHaveLength(before.results.length);
      expect(restored.results).toEqual(expect.arrayContaining(before.results));
      await switches.nth(1).click();
      await expect.poll(names).not.toContain('create_document');
      const forbidden = await rpc('tools/call', {
        name: 'batch_canvas',
        arguments: { ...apply, expectedRevision: restored.revision },
      });
      expect(forbidden.structuredContent.error.code).toBe('FORBIDDEN');
      const edit = {
        docId,
        operations: [{ kind: 'update_shape', elementId: a, text: 'Edit only' }],
      };
      const p = await call('batch_canvas', edit);
      await call('batch_canvas', {
        ...edit,
        expectedRevision: p.revision,
        preview: false,
      });
      expect((await list()).results).toContainEqual(
        expect.objectContaining({ id: a, text: 'Edit only' })
      );
    }
  );
});

test('MCP keeps charts vectorial, warns about original bitmap attachments and fits wide diagrams', async ({
  page,
  electronApp,
}, info) => {
  await withBridge(page, electronApp, async ({ call, names }, switches) => {
    for (const i of [1, 2]) await switches.nth(i).click();
    await expect.poll(names).toContain('update_connector');
    const { docId } = await call('create_document', {
      title: 'Fictional dashboard',
      text: 'Overview',
    });
    await call('create_chart', {
      docId,
      placement: 'canvas',
      title: 'Traffic',
      bounds: { x: 650, y: 40, width: 510, height: 315 },
      source: {
        kind: 'own',
        rows: [
          { x: 'Mon', y: 42 },
          { x: 'Tue', y: 27 },
        ],
      },
      type: 'bar',
    });
    const data = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 60;
      canvas.height = 25;
      const context = canvas.getContext('2d')!;
      context.fillStyle = '#ff1300';
      context.fillRect(0, 0, 60, 25);
      return canvas.toDataURL('image/png').split(',')[1];
    });
    await call('append_to_document', { docId, text: 'Another paragraph' });
    await call('append_to_document', {
      docId,
      text: 'Last line on the closed page',
    });
    const image = await call('attach_file', {
      docId,
      name: 'sample.png',
      image: true,
      mime: 'image/png',
      data,
    });
    await call('draw_path', {
      docId,
      points: [
        [15, 385],
        [280, 410],
        [371, 428],
      ],
      width: 6,
      color: '#098F88',
    });
    const add = async (x: number, text: string) =>
      (
        await call('add_canvas_element', {
          docId,
          kind: 'rect',
          bounds: { x, y: 520, width: 175, height: 70 },
          text,
        })
      ).elementId;
    const from = await add(10, 'First'),
      to = await add(660, 'Second');
    await call('connect_elements', {
      docId,
      from,
      to,
      mode: 'curve',
      label: 'Samples',
    });
    const svg = await call('export_canvas', { docId, format: 'svg' });
    expect(svg.warnings).toContainEqual({
      elementId: image.blockId,
      code: 'BITMAP_PLACEHOLDER',
    });
    const xml = Buffer.from(svg.data, 'base64').toString('utf8');
    expect(xml).not.toMatch(/<image|data:image|foreignObject/i);
    expect(xml).toContain('Traffic');
    expect(xml).toContain('Last line on the closed page');
    expect(xml).toContain('sample.png');
    expect(xml).toMatch(/<path[^>]+ C /);
    expect(xml).toContain('Samples');
    expect(xml.toLowerCase()).toContain('#098f88');
    const hybrid = await call('export_canvas', {
      docId,
      format: 'svg',
      embedImages: true,
    });
    expect(hybrid.embeddedRaster).toBe(true);
    const hybridXml = Buffer.from(hybrid.data, 'base64').toString('utf8');
    expect(hybridXml).toContain('data:image/png;base64,');
    expect(hybridXml).toContain('Traffic');
    expect(hybridXml).toContain('Samples');
    expect(hybridXml).toMatch(/<path[^>]+ C /);
    const png = await call('export_canvas', { docId, format: 'png' });
    expect(png.warnings).toEqual([]);
    await writeFile(info.outputPath('dashboard-vector.svg'), xml);
    await writeFile(
      info.outputPath('dashboard-png.png'),
      Buffer.from(png.data, 'base64')
    );
    const painted = await page.evaluate(async url => {
      const img = new Image();
      img.src = url;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      const bytes = ctx.getImageData(0, 0, 500, 370).data;
      let count = 0;
      for (let i = 0; i < bytes.length; i += 4)
        if (bytes[i] > 240 && bytes[i + 1] < 35 && bytes[i + 2] < 10) count++;
      return count;
    }, 'data:image/png;base64,' + png.data);
    expect(painted).toBeGreaterThan(1000);
    await add(20000, 'Far end');
    const wide = await call('export_canvas', { docId, format: 'svg' });
    expect(wide.area.width).toBeGreaterThan(20000);
    expect(wide.previewSize.width).toBeLessThanOrEqual(1280);
    expect(Buffer.from(wide.data, 'base64').toString()).toContain('Far end');
    const widePng = await call('export_canvas', { docId, format: 'png' });
    expect(widePng.width).toBeLessThanOrEqual(8192);
    expect(widePng.area).toEqual(wide.area);
    const crop = { x: 19975, y: 500, width: 240, height: 115 };
    const zone = await call('export_canvas', {
      docId,
      format: 'svg',
      bounds: crop,
    });
    expect(zone.area).toEqual(crop);
    const part = Buffer.from(zone.data, 'base64').toString();
    expect(part).toContain('Far end');
    expect(part).not.toContain('Traffic');
    expect(part).not.toContain('Samples');
  });
});

test('MCP previews note edits without writes and undoes the entire batch', async ({
  page,
  electronApp,
}) => {
  await withBridge(
    page,
    electronApp,
    async ({ names, call, rpc }, switches) => {
      await switches.nth(1).click();
      await expect.poll(names).toContain('create_document');
      expect(await names()).not.toContain('batch_blocks');
      const { docId } = await call('create_document', {
        title: 'Fictional edit batch',
        text: 'Updates',
      });
      const {
        blocks: [heading, task, fold, code],
      } = await call('add_blocks', {
        docId,
        blocks: [
          { kind: 'text', text: 'Draft' },
          { kind: 'todo', text: 'Review', checked: false },
          { kind: 'toggle', text: 'Details' },
          { kind: 'code', text: 'let n = 1' },
        ],
      });
      await switches.nth(2).click();
      await switches.nth(3).click();
      await expect.poll(names).toContain('undo_change');
      const batch = {
        docId,
        operations: [
          {
            blockId: heading,
            expectedText: 'Draft',
            text: 'Ready today',
            format: { kind: 'h2', bold: true, start: 6, end: 11 },
          },
          { blockId: task, expectedText: 'Review', checked: true },
          { blockId: fold, expectedText: 'Details', collapsed: true },
          { blockId: code, expectedText: 'let n = 1', text: 'let n = 2' },
        ],
      };
      const list = () => call('list_blocks', { docId });
      const history = async () => (await call('list_history', {})).results;
      const before = await list();
      const log = await history();
      const preview = await call('batch_blocks', batch);
      expect(preview).toMatchObject({
        preview: true,
        revision: before.revision,
      });
      expect(preview.results[0]).toMatchObject({
        before: { text: 'Draft' },
        after: { text: 'Ready today', type: 'h2' },
      });
      expect(await history()).toEqual(log);
      expect(preview.changeId).toBeUndefined();
      const apply = {
        ...batch,
        preview: false,
        expectedRevision: preview.revision,
      };
      const reject = async (args: object, code: string) => {
        const result = await rpc('tools/call', {
          name: 'batch_blocks',
          arguments: args,
        });
        expect(result.isError).toBe(true);
        expect(result.structuredContent.error.code).toBe(code);
      };
      await reject({ ...batch, preview: false }, 'REVISION_REQUIRED');
      await reject(
        { ...apply, operations: [...batch.operations, batch.operations[0]] },
        'DUPLICATE_TARGET'
      );
      await reject(
        {
          ...apply,
          operations: [
            batch.operations[0],
            { ...batch.operations[1], expectedText: 'stale' },
          ],
        },
        'TEXT_CONFLICT'
      );
      await reject(
        {
          ...apply,
          operations: [
            batch.operations[0],
            {
              ...batch.operations[1],
              format: { start: 0, end: 222, bold: true },
            },
          ],
        },
        'INVALID_OPERATION'
      );
      expect(await list()).toEqual(before);
      expect(await history()).toEqual(log);
      await page.keyboard.press('Escape');
      await clickSideBarAllPageButton(page);
      await getPageByTitle(page, 'Fictional edit batch').click();
      const editor = page.locator('affine-page-root');
      await expect(editor).toContainText('Draft');
      // Opening the editor normalizes a code block's default language.
      // Compare undo against the exact page state at the time of application.
      const opened = await list();
      const current = await call('batch_blocks', batch);
      expect(current.revision).toBe(opened.revision);
      const committed = await call('batch_blocks', {
        ...apply,
        expectedRevision: current.revision,
      });
      await expect(editor).toContainText('Ready today');
      await expect(editor).toContainText('let n = 2');
      const after = await list();
      expect(after.revision).toBe(committed.revision);
      expect(after.results).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            blockId: heading,
            text: 'Ready today',
            type: 'h2',
            marks: expect.arrayContaining([
              expect.objectContaining({ bold: true, start: 6, end: 11 }),
            ]),
          }),
          expect.objectContaining({ blockId: task, checked: true }),
          expect.objectContaining({ blockId: fold, collapsed: true }),
        ])
      );
      expect(committed.changeId).toBeTruthy();
      const entries = await history();
      expect(entries).toHaveLength(log.length + 1);
      expect(entries[0]).toMatchObject({
        tool: 'batch_blocks',
        changeId: committed.changeId,
        undoable: true,
      });
      await call('undo_change', { docId, changeId: entries[0].changeId });
      await expect(editor).toContainText('Draft');
      expect((await list()).results).toEqual(opened.results);
      const pending = await call('batch_blocks', batch);
      await call('edit_block', {
        docId,
        blockId: heading,
        expectedText: 'Draft',
        text: 'Independent edit',
      });
      await reject(
        { ...apply, expectedRevision: pending.revision },
        'REVISION_CONFLICT'
      );
      await expect(editor).toContainText('Independent edit');
      expect((await list()).results).toContainEqual(
        expect.objectContaining({ blockId: task, checked: false })
      );
    }
  );
});

test('MCP exports filtered linked databases on closed pages without leaking missing sources', async ({
  page,
  electronApp,
}, info) => {
  await withBridge(page, electronApp, async ({ names, call }, switches) => {
    for (const i of [1, 2, 3]) await switches.nth(i).click();
    await expect.poll(names).toContain('trash_document');
    const title = 'Fictional inventory';
    const { docId: sourceDocId } = await call('create_document', {
      title,
      text: 'Source only',
    });
    const { docId } = await call('create_document', {
      title: 'Fictional report',
      text: 'Project review',
    });
    const { databaseId, fields, rowIds } = await call('create_database', {
      docId: sourceDocId,
      title: 'Equipment & budget',
      columns: [
        { name: 'Status', type: 'select', options: ['Ready', 'Pending'] },
        { name: 'Cost', type: 'number' },
        { name: 'Done', type: 'checkbox' },
      ],
      rows: [
        { title: 'Room 10', values: ['Ready', 125, true] },
        { title: 'Hidden row', values: ['Pending', 987, false] },
        { title: 'Room 2', values: ['Ready', 75, false] },
      ],
    });
    const view = {
      docId,
      sourceDocId,
      sourceBlockId: databaseId,
      layout: 'table',
      filter: 'Ready',
      order: 'asc',
    };
    const { blockId } = await call('create_view', view);
    const render = async (name: string) => {
      const result = await call('export_canvas', { docId, format: 'svg' });
      const xml = Buffer.from(result.data, 'base64').toString();
      expect(xml).not.toMatch(
        /<image|data:image|foreignObject|Hidden row|Source only/
      );
      await writeFile(info.outputPath(name + '.svg'), xml);
      const png = await call('export_canvas', { docId, format: 'png' });
      await writeFile(
        info.outputPath(name + '.png'),
        Buffer.from(png.data, 'base64')
      );
      return { xml, warnings: result.warnings };
    };
    const table = await render('linked-table');
    expect(table.warnings).toEqual([]);
    expect(table.xml).toContain('Equipment &amp; budget');
    expect(table.xml).toContain('Status');
    expect(table.xml).toContain('Ready');
    expect(table.xml).toContain('125');
    expect(table.xml.indexOf('Room 2')).toBeGreaterThan(-1);
    expect(table.xml.indexOf('Room 2')).toBeLessThan(
      table.xml.indexOf('Room 10')
    );
    await call('update_database_cell', {
      docId: sourceDocId,
      databaseId,
      columnId: fields[1],
      rowId: rowIds[0],
      value: 234,
    });
    for (const layout of ['list', 'gallery']) {
      await call('update_view', { ...view, blockId, layout, order: 'desc' });
      const { xml } = await render('linked-' + layout);
      expect(xml).toContain('data-view="' + layout + '"');
      expect(xml).toContain('>234<');
      expect(xml).not.toContain('>125<');
      expect(xml.indexOf('Room 10')).toBeLessThan(xml.indexOf('Room 2'));
    }
    await call('update_view', {
      ...view,
      blockId,
      layout: 'dashboard',
      tiles: [
        {
          field: fields[1],
          operation: 'sum',
          display: 'metric',
          title: 'Budget subtotal',
        },
        {
          field: fields[1],
          group: 'title',
          operation: 'sum',
          display: 'bars',
          title: 'Costs per room',
        },
      ],
    });
    const { xml } = await render('linked-dashboard');
    expect(xml).toContain('Budget subtotal');
    expect(xml).toContain('>309<');
    expect(xml).toContain('Costs per room');
    const crop = await call('export_canvas', {
      docId,
      format: 'svg',
      bounds: { x: 10, y: 275, width: 420, height: 90 },
    });
    expect(Buffer.from(crop.data, 'base64').toString()).toContain(
      'Costs per room'
    );
    await call('trash_document', { docId: sourceDocId, expectedTitle: title });
    const unavailable = await render('linked-unavailable');
    expect(unavailable.warnings).toContainEqual({
      elementId: blockId,
      code: 'LINKED_SOURCE_UNAVAILABLE',
    });
    expect(unavailable.xml).not.toMatch(
      /Equipment|Budget subtotal|Room 10|309/
    );
    await call('restore_document', { docId: sourceDocId });
    expect((await render('linked-restored')).xml).toContain('>309<');
  });
});

test('MCP preserves a mention through a full note batch, pagination and undo', async ({
  page,
  electronApp,
}) => {
  await withBridge(
    page,
    electronApp,
    async ({ names, call, rpc }, switches) => {
      for (const i of [1, 2, 3]) await switches.nth(i).click();
      await expect.poll(names).toContain('undo_change');
      const { docId } = await call('create_document', {
        title: 'Fictional workbook',
        text: 'Overview',
      });
      const target = await call('create_document', {
        title: 'Fictional index',
        text: 'Index',
      });
      const blocks = Array.from({ length: 100 }, (_, i) => ({
        kind: 'text',
        text: 'Line ' + i,
      }));
      const added = await call('add_blocks', { docId, blocks });
      const ids: string[] = added.blocks;
      const last = ids[99];
      await call('insert_page_mention', {
        docId,
        blockId: last,
        expectedText: blocks[99].text,
        targetDocId: target.docId,
      });
      async function readAll() {
        const rows = new Map<
          string,
          { blockId: string; text: string; marks?: unknown[] }
        >();
        let offset: number | null = 0;
        do {
          const result = await call('list_blocks', { docId, offset });
          for (const block of result.results)
            if (ids.includes(block.blockId)) rows.set(block.blockId, block);
          if (result.nextOffset !== null)
            expect(result.nextOffset).toBeGreaterThan(offset);
          offset = result.nextOffset;
        } while (offset !== null);
        expect(rows.size).toBe(100);
        return rows;
      }
      const before = await readAll();
      const operations = ids.map(blockId => {
        const expectedText = before.get(blockId)!.text;
        return { blockId, expectedText, text: 'Edited ' + expectedText };
      });
      const extra = await rpc('tools/call', {
        name: 'batch_blocks',
        arguments: { docId, operations: [...operations, operations[0]] },
      });
      expect(extra.structuredContent.error.code).toBe('INVALID_ARGUMENT');
      const preview = await call('batch_blocks', { docId, operations });
      expect(preview.results).toHaveLength(100);
      expect(await readAll()).toEqual(before);
      const batch = await call('batch_blocks', {
        docId,
        operations,
        preview: false,
        expectedRevision: preview.revision,
      });
      const after = await readAll();
      for (const entry of operations)
        expect(after.get(entry.blockId)?.text).toBe(entry.text);
      expect(after.get(last)?.marks).toContainEqual(
        expect.objectContaining({ targetDocId: target.docId })
      );
      await call('undo_change', { docId, changeId: batch.changeId });
      expect(await readAll()).toEqual(before);
    }
  );
});

test('MCP preserves element IDs and link endpoints when grouping and releasing shapes', async ({
  page,
  electronApp,
}, info) => {
  await withBridge(page, electronApp, async ({ names, call }, switches) => {
    for (const i of [1, 2]) await switches.nth(i).click();
    await expect.poll(names).toContain('group_canvas');
    const { docId } = await call('create_document', {
      title: 'Fictional LAN',
      text: 'Test network',
      mode: 'edgeless',
    });
    const add = async (x: number, text: string) =>
      (
        await call('add_canvas_element', {
          docId,
          kind: 'rect',
          text,
          bounds: { x, y: 260, width: 164, height: 70 },
          fill: '#e5efff',
          stroke: '#3061bf',
        })
      ).elementId;
    const from = await add(10, '192.0.2.1'),
      to = await add(330, '192.0.2.2');
    const { elementId: link } = await call('connect_elements', {
      docId,
      from,
      to,
      label: 'LAN',
      mode: 'orthogonal',
    });
    const { elementId: brush } = await call('draw_path', {
      docId,
      color: '#098F88',
      width: 4,
      points: [
        [15, 350],
        [95, 352],
        [175, 348],
      ],
    });
    const read = () => call('list_canvas', { docId });
    const before = await read();
    const mixed = await call('group_canvas', {
      docId,
      title: 'Mixed',
      elementIds: [from, brush],
    });
    try {
      expect((await read()).results).toContainEqual(
        expect.objectContaining({
          elementId: mixed.elementId,
          children: expect.arrayContaining([from, brush]),
        })
      );
    } finally {
      await call('ungroup_canvas', { docId, elementId: mixed.elementId });
    }
    const { elementId } = await call('group_canvas', {
      docId,
      title: 'LAN',
      elementIds: [from, to],
    });
    const grouped = await read();
    expect(grouped.results).toContainEqual(
      expect.objectContaining({
        elementId,
        children: expect.arrayContaining([from, to]),
      })
    );
    for (const id of [from, to])
      expect(grouped.results).toContainEqual(
        expect.objectContaining({ elementId: id, groupId: elementId })
      );
    const nested = await call('group_canvas', {
      docId,
      title: 'Rack',
      elementIds: [elementId, brush],
    });
    expect((await read()).results).toContainEqual(
      expect.objectContaining({
        elementId: nested.elementId,
        children: expect.arrayContaining([elementId, brush]),
      })
    );
    await call('style_canvas_element', {
      docId,
      elementId: nested.elementId,
      text: 'Rack renamed',
      locked: true,
    });
    expect((await read()).results).toContainEqual(
      expect.objectContaining({
        elementId: nested.elementId,
        title: 'Rack renamed',
        locked: true,
      })
    );
    await call('style_canvas_element', {
      docId,
      elementId: nested.elementId,
      locked: false,
    });
    await call('ungroup_canvas', { docId, elementId: nested.elementId });
    const exported = await call('export_canvas', { docId, format: 'svg' });
    const xml = Buffer.from(exported.data, 'base64').toString();
    for (const label of ['192.0.2.1', '192.0.2.2', 'LAN'])
      expect(xml).toContain(label);
    await writeFile(info.outputPath('group.svg'), xml);
    const released = await call('ungroup_canvas', { docId, elementId });
    expect(released.children.sort()).toEqual([from, to].sort());
    const after = await read();
    expect(after.results).toHaveLength(before.results.length);
    for (const id of [from, to, brush])
      expect(after.results).toContainEqual(
        expect.objectContaining({ elementId: id })
      );
    expect(after.results).toContainEqual(
      expect.objectContaining({
        elementId: link,
        from: expect.objectContaining({ id: from }),
        to: expect.objectContaining({ id: to }),
      })
    );
  });
});

test('sheet and layout require an explicit apply and a current revision', async ({
  page,
  electronApp,
}) => {
  await withBridge(
    page,
    electronApp,
    async ({ names, call, rpc }, switches) => {
      for (const i of [1, 2]) await switches.nth(i).click();
      await expect.poll(names).toContain('layout_canvas');
      const { docId } = await call('create_document', {
        title: 'Fictional preview',
        text: 'Overview',
      });
      for (const x of [10, 20])
        await call('add_canvas_element', {
          docId,
          kind: 'rect',
          text: 'Box',
          bounds: { x, y: 200, width: 120, height: 60 },
        });
      const noSheet = await call('batch_spreadsheet', {
        docId,
        operations: [{ kind: 'cells', cells: [{ cell: 'A1', value: 42 }] }],
      });
      expect(noSheet.preview).toBe(true);
      const empty = await rpc('tools/call', {
        name: 'read_spreadsheet',
        arguments: { docId, range: 'A1' },
      });
      expect(empty.isError).toBe(true);
      await call('write_cells', {
        docId,
        cells: [{ cell: 'B2', value: 'initial' }],
      });
      const snapshot = async () => ({
        sheet: await call('read_spreadsheet', { docId, range: 'A1:B2' }),
        canvas: await call('list_canvas', { docId }),
        history: await call('list_history', {}),
      });
      for (const name of ['batch_spreadsheet', 'layout_canvas']) {
        const args =
          name === 'layout_canvas'
            ? { docId, gap: 200 }
            : {
                docId,
                operations: [
                  { kind: 'cells', cells: [{ cell: 'A1', value: 42 }] },
                ],
              };
        const before = await snapshot();
        const plan = await call(name, args);
        expect(plan.preview).toBe(true);
        expect(await snapshot()).toEqual(before);
        const rejected = async (extra: object, code: string) => {
          const result = await rpc('tools/call', {
            name,
            arguments: { ...args, preview: false, ...extra },
          });
          expect(result.structuredContent.error.code).toBe(code);
        };
        await rejected({}, 'REVISION_REQUIRED');
        expect(await snapshot()).toEqual(before);
        await call('write_cells', {
          docId,
          cells: [{ cell: 'B2', value: name }],
        });
        const changed = await snapshot();
        await rejected(
          { expectedRevision: plan.revision },
          'REVISION_CONFLICT'
        );
        expect(await snapshot()).toEqual(changed);
        const fresh = await call(name, {
          ...args,
          expectedRevision: changed.sheet.revision,
        });
        expect(fresh.preview).toBe(true);
        expect(await snapshot()).toEqual(changed);
        const result = await call(name, {
          ...args,
          preview: false,
          expectedRevision: fresh.revision,
        });
        expect(result.preview).toBe(false);
        expect(result.revision).not.toBe(fresh.revision);
      }
    }
  );
});

test('scoped MCP search finds live fields and paginates inside a page', async ({
  page,
  electronApp,
}) => {
  await withBridge(
    page,
    electronApp,
    async ({ call, rpc, names }, switches) => {
      for (const i of [1, 2]) await switches.nth(i).click();
      await expect.poll(names).toContain('write_cells');
      const { workspace } = await call('workspace_status', {});
      const { folderId } = await call('create_folder', { name: 'Lab' });
      const child = await call('create_folder', {
        parentId: folderId,
        name: 'Nested',
      });
      const { tagId } = await call('create_tag', { name: 'Network' });
      const { docId } = await call('create_document', {
        title: 'Fictional marker',
        text: 'Marker',
      });
      const outside = await call('create_document', {
        title: 'Marker outside',
        text: 'Marker was active on Monday. Marker was offline on Tuesday.',
      });
      await call('link_document', { docId, folderId: child.folderId });
      await call('set_tag', { docId, tagId, enabled: true });
      const { databaseId, fields, rowIds } = await call('create_database', {
        docId,
        title: 'Inventory',
        columns: [{ name: 'Status', type: 'rich-text' }],
        rows: [{ title: 'Router', values: ['Marker'] }],
      });
      await call('write_cells', {
        docId,
        cells: [
          { cell: 'A2', value: 'Marker' },
          { cell: 'B2', value: '=2+2' },
        ],
      });
      const shape = async (x: number, text: string) =>
        (
          await call('add_canvas_element', {
            docId,
            kind: 'rect',
            bounds: { x, y: 260, width: 140, height: 80 },
            text,
          })
        ).elementId;
      const from = await shape(10, 'Marker');
      const to = await shape(240, 'Sink');
      const { elementId } = await call('connect_elements', {
        docId,
        from,
        to,
        label: 'Marker',
      });
      const revision = async () =>
        (await call('list_blocks', { docId })).revision;
      const before = await revision();
      const search = {
        folderId,
        tagId,
        workspaceId: workspace.workspaceId,
        query: 'marker',
        match: 'exact',
        limit: 2,
      };
      const started = Date.now();
      const hits = [];
      let offset: number | null = 0;
      do {
        const data = await call('doc_search', { ...search, offset });
        if (data.hasMore) expect(data.nextOffset).toBeGreaterThan(offset);
        hits.push(...data.results);
        offset = data.nextOffset;
      } while (offset !== null);
      console.log('SEARCH_MS', Date.now() - started);
      expect(hits.map(h => h.type).sort()).toEqual([
        'cell',
        'connector',
        'database',
        'note',
        'shape',
      ]);
      for (const hit of hits)
        expect(hit).toMatchObject({
          docId,
          revision: before,
          snippet: 'Marker',
          link: expect.stringContaining(docId),
        });
      expect(hits.find(h => h.type === 'database')).toMatchObject({
        blockId: databaseId,
        rowId: rowIds[0],
        columnId: fields[0],
        property: 'Status',
      });
      expect(hits.find(h => h.type === 'shape').elementId).toBe(from);
      expect(hits.find(h => h.type === 'connector').elementId).toBe(elementId);
      expect(
        (
          await call('doc_search', {
            query: '4',
            match: 'exact',
            types: ['cell'],
            docId,
          })
        ).results[0]
      ).toMatchObject({ cell: 'B2', raw: '=2+2' });
      const notes = await call('doc_search', {
        query: 'marker',
        types: ['note'],
      });
      expect(notes.results).toContainEqual(
        expect.objectContaining({
          docId: outside.docId,
          occurrences: [
            expect.objectContaining({ index: 0 }),
            expect.objectContaining({ index: 29 }),
          ],
        })
      );
      for (const name of ['doc_search', 'search_data', 'audit_document']) {
        const args =
          name === 'audit_document' ? { docId } : { docId, query: 'marker' };
        const error = await rpc('tools/call', {
          name,
          arguments: { ...args, workspaceId: 'other' },
        });
        expect(error.structuredContent.error.code).toBe('WORKSPACE_MISMATCH');
      }
      expect(await revision()).toBe(before);
      await call('write_cells', {
        docId,
        cells: [{ cell: 'A2', value: 'Changed' }],
      });
      expect(
        (await call('doc_search', { ...search, types: ['cell'] })).results
      ).toEqual([]);
      expect(
        (await call('search_data', { docId, query: 'Changed', exact: true }))
          .results[0].cell
      ).toBe('A2');
    }
  );
});

test('scoped MCP audit distinguishes networks and reports broken sources without writes', async ({
  page,
  electronApp,
}) => {
  await withBridge(
    page,
    electronApp,
    async ({ call, rpc, names }, switches) => {
      for (const i of [1, 2, 3]) await switches.nth(i).click();
      await expect.poll(names).toContain('trash_document');
      const { folderId } = await call('create_folder', {
        name: 'Fictional rack',
      });
      const create = async (title: string) =>
        (await call('create_document', { title, text: 'Example' })).docId;
      const a = await create('Sheet');
      const b = await create('Database');
      const source = await create('Temporary source');
      for (const docId of [a, b])
        await call('link_document', { docId, folderId });
      await call('import_csv', {
        docId: a,
        csv: 'IP;Network\n192.0.2.1;Lab\n192.0.2.1;Guests\n192.0.2.2;Guests',
      });
      await call('create_database', {
        docId: b,
        title: 'Assets',
        columns: [
          { name: 'IP', type: 'rich-text' },
          { name: 'Network', type: 'rich-text' },
        ],
        rows: [
          { title: 'Switch', values: ['192.0.2.1', 'Lab'] },
          { title: 'AP', values: ['192.0.2.2', 'Lab'] },
        ],
      });
      const {
        blocks: [blockId],
      } = await call('add_blocks', {
        docId: b,
        blocks: [{ kind: 'text', text: 'Target' }],
      });
      await call('insert_page_mention', {
        docId: b,
        blockId,
        expectedText: 'Target',
        targetDocId: source,
      });
      const { databaseId } = await call('create_database', {
        docId: source,
        title: 'Devices',
        columns: [{ name: 'Port', type: 'number' }],
        rows: [{ title: 'Router', values: [1] }],
      });
      await call('create_view', {
        docId: a,
        sourceDocId: source,
        sourceBlockId: databaseId,
        layout: 'table',
      });
      await call('trash_document', {
        docId: source,
        expectedTitle: 'Temporary source',
      });
      const rule = { kind: 'ipv4', field: 'IP', groupBy: ['Network'] };
      const revisions = async () => [
        (await call('list_blocks', { docId: a })).revision,
        (await call('list_blocks', { docId: b })).revision,
      ];
      const before = await revisions();
      const started = Date.now();
      const result = await call('audit_document', {
        folderId,
        duplicates: [rule],
      });
      console.log('AUDIT_MS', Date.now() - started);
      expect(result.scanned).toBe(2);
      expect(result.checked).toEqual([5]);
      expect(
        result.findings.map((f: { code: string }) => f.code).sort()
      ).toEqual(['BROKEN_REFERENCE', 'BROKEN_VIEW', 'DUPLICATE_IP']);
      expect(result.findings).toContainEqual(
        expect.objectContaining({
          code: 'DUPLICATE_IP',
          evidence: expect.objectContaining({
            value: '192.0.2.1',
            group: ['Lab'],
          }),
        })
      );
      const ignored = await call('audit_document', {
        scope: 'workspace',
        duplicates: [{ ...rule, ignore: ['192.0.2.1'] }],
      });
      expect(
        ignored.findings.some(
          (f: { code: string }) => f.code === 'DUPLICATE_IP'
        )
      ).toBe(false);
      const invalid = await rpc('tools/call', {
        name: 'audit_document',
        arguments: { folderId, duplicates: [{ kind: 'ipv4', field: 'IP' }] },
      });
      expect(invalid.structuredContent.error.code).toBe('INVALID_ARGUMENT');
      expect(await revisions()).toEqual(before);
    }
  );
});

test('experimental presets, portable diagram, pressure ink and live shape label stay editable', async ({
  page,
  electronApp,
}) => {
  await withBridge(
    page,
    electronApp,
    async ({ names, call, rpc }, switches) => {
      for (const i of [1, 2, 3]) await switches.nth(i).click();
      await expect.poll(names).toContain('bind_canvas_label');
      const source = (
        await call('create_document', {
          title: 'Fictional inventory',
          text: 'Test only',
        })
      ).docId;
      const dest = (
        await call('create_document', {
          title: 'Fictional diagram',
          text: 'Test only',
          mode: 'edgeless',
        })
      ).docId;
      await call('write_cells', {
        docId: source,
        cells: [{ cell: 'A2', value: '192.0.2.1' }],
      });
      const presets = await call('list_canvas_presets', { query: 'router' });
      expect(presets.results[0].id).toBe('router');
      const a = await call('add_canvas_element', {
        docId: dest,
        kind: 'rect',
        preset: 'router',
        bounds: { x: 10, y: 100, width: 160, height: 80 },
      });
      const b = await call('add_canvas_element', {
        docId: dest,
        kind: 'rect',
        preset: 'server',
        bounds: { x: 350, y: 180, width: 160, height: 80 },
      });
      const edge = await call('connect_elements', {
        docId: dest,
        from: a.elementId,
        to: b.elementId,
        cornerRadius: 14,
        lineStyle: 'dot',
        startStyle: 'Circle',
        endStyle: 'Triangle',
        label: 'LAN',
        labelDistance: 0.3,
      });
      const ink = await call('draw_path', {
        docId: dest,
        points: [
          [20, 300],
          [100, 330],
          [160, 300],
        ],
        pressure: [0.2, 0.8, 0.4],
        pen: 'marker',
        width: 8,
        color: '#2563EB',
      });
      const read = () => call('list_canvas', { docId: dest });
      const before = await read();
      expect(before.results).toContainEqual(
        expect.objectContaining({
          elementId: ink.elementId,
          inkStyle: 'marker',
        })
      );
      expect(before.results).toContainEqual(
        expect.objectContaining({
          elementId: edge.elementId,
          cornerRadius: 14,
          dotted: true,
          front: 'Circle',
          rear: 'Triangle',
        })
      );
      const args = {
        docId: dest,
        elementId: a.elementId,
        action: 'link',
        sourceDocId: source,
        cell: 'A2',
        prefix: 'IP ',
      };
      const preview = await call('bind_canvas_label', args);
      expect(preview.preview).toBe(true);
      expect((await read()).revision).toBe(before.revision);
      await call('bind_canvas_label', {
        ...args,
        preview: false,
        expectedRevision: before.revision,
      });
      expect((await read()).results).toContainEqual(
        expect.objectContaining({
          elementId: a.elementId,
          liveLabel: 'IP 192.0.2.1',
        })
      );
      await call('write_cells', {
        docId: source,
        cells: [{ cell: 'A2', value: '192.0.2.2' }],
      });
      expect((await read()).results).toContainEqual(
        expect.objectContaining({
          elementId: a.elementId,
          liveLabel: 'IP 192.0.2.2',
        })
      );
      const pic = await call('export_canvas', { docId: dest, format: 'svg' });
      const svg = Buffer.from(pic.data, 'base64').toString();
      expect(svg).toContain('IP 192.0.2.2');
      expect(svg).toContain('fill-opacity="0.4"');
      const component = await call('export_canvas_component', {
        docId: dest,
        elementIds: [a.elementId, b.elementId],
        origin: [30, 500],
      });
      expect(component.format).toBe('affine-component-v1');
      expect(component.operations).toHaveLength(3);
      expect(JSON.stringify(component.operations)).not.toContain('192.0.2.2');
      expect(JSON.stringify(component.operations)).not.toContain(source);
      expect(
        component.operations.find(
          (o: { kind: string }) => o.kind === 'connector'
        )
      ).toMatchObject({
        from: expect.stringMatching(/^node-/),
        to: expect.stringMatching(/^node-/),
        cornerRadius: 14,
      });
      const batch = await call('batch_canvas', {
        docId: dest,
        operations: component.operations,
      });
      expect(batch.preview).toBe(true);
      const blocked = await rpc('tools/call', {
        name: 'batch_canvas',
        arguments: {
          docId: dest,
          operations: component.operations,
          preview: false,
          expectedRevision: batch.revision,
        },
      });
      expect(blocked.isError).toBe(true);
      expect(JSON.parse(blocked.content[0].text).error.code).toBe(
        'CELL_LOCKED'
      );
      expect((await read()).revision).toBe(batch.revision);
      const missing = await rpc('tools/call', {
        name: 'bind_canvas_label',
        arguments: { ...args, sourceDocId: 'unavailable' },
      });
      expect(missing.isError).toBe(true);
      const rev = (await read()).revision;
      await call('bind_canvas_label', {
        docId: dest,
        elementId: a.elementId,
        action: 'unlink',
        preview: false,
        expectedRevision: rev,
      });
      expect(
        (await read()).results.find(
          (r: { elementId: string }) => r.elementId === a.elementId
        ).liveLabel
      ).toBeUndefined();
      const unlinked = await read();
      const fresh = await call('batch_canvas', {
        docId: dest,
        operations: component.operations,
      });
      await call('batch_canvas', {
        docId: dest,
        operations: component.operations,
        preview: false,
        expectedRevision: fresh.revision,
      });
      expect((await read()).results).toHaveLength(unlinked.results.length + 3);
    }
  );
});

test('experimental diagram library and pen selector work through the desktop UI', async ({
  page,
  electronApp,
}) => {
  await withBridge(page, electronApp, async ({ names, call }, switches) => {
    for (const i of [1, 2]) await switches.nth(i).click();
    await expect.poll(names).toContain('list_canvas_presets');
    const { docId } = await call('create_document', {
      title: 'Fictional canvas UI',
      text: 'UI test only',
      mode: 'edgeless',
    });
    await page.keyboard.press('Escape');
    await clickSideBarAllPageButton(page);
    await getPageByTitle(page, 'Fictional canvas UI').click();
    const root = page.locator('affine-edgeless-root');
    if (!(await root.isVisible()))
      await page.getByTestId('switch-edgeless-mode-button').click();
    await expect(root).toBeVisible();
    // A small desktop window paginates the senior toolbar. Locate real
    // controls by navigating the available pages rather than assuming page one.
    const toolbar = locateEdgelessToolbar(page);
    const tool = async (name: string) => {
      const target = toolbar.locator(`.edgeless-${name}-button`).first();
      for (const direction of ['prev', 'next']) {
        const nav = toolbar.locator(
          `.senior-nav-button-wrapper.${direction} > icon-button`
        );
        for (let i = 0; i < 12; i++) {
          if (await target.isVisible()) return target;
          if (
            !(await nav.isVisible()) ||
            (await nav.getAttribute('disabled')) !== null
          )
            break;
          const items = toolbar.locator('.senior-tools');
          const before = await items.evaluate(el => el.innerHTML);
          await nav.click();
          await expect
            .poll(() => items.evaluate(el => el.innerHTML))
            .not.toBe(before);
        }
      }
      await expect(target).toBeVisible();
      return target;
    };
    const shape = await tool('shape');
    await expect(shape).toBeVisible();
    await shape.click({ position: { x: 2, y: 2 } });
    const library = page
      .locator('edgeless-shape-menu')
      .getByLabel('Diagram shape library');
    await expect(library).toBeVisible();
    await library.selectOption('router');
    const canvas = await root.boundingBox();
    if (!canvas) throw new Error('Canvas unavailable');
    await page.mouse.click(
      canvas.x + canvas.width * 0.65,
      canvas.y + canvas.height * 0.4
    );
    await expect
      .poll(async () =>
        (await call('list_canvas', { docId })).results.some(
          (r: { text?: string }) => r.text?.includes('Router')
        )
      )
      .toBe(true);
    const pen = await tool('pen');
    await pen.click();
    const selector = page.locator('edgeless-pen-menu').getByLabel('Pen type');
    if (!(await selector.isVisible())) {
      await page.locator('.edgeless-brush-button').first().click();
    }
    await expect(selector).toBeVisible();
    await selector.selectOption('marker');
    await page.mouse.move(
      canvas.x + canvas.width * 0.55,
      canvas.y + canvas.height * 0.65
    );
    await page.mouse.down();
    await page.mouse.move(
      canvas.x + canvas.width * 0.75,
      canvas.y + canvas.height * 0.65,
      { steps: 10 }
    );
    await page.mouse.up();
    await expect
      .poll(async () =>
        (await call('list_canvas', { docId })).results.some(
          (r: { kind?: string; inkStyle?: string }) =>
            r.kind === 'brush' && r.inkStyle === 'marker'
        )
      )
      .toBe(true);
    const eraser = await tool('eraser');
    await eraser.click();
    await page.keyboard.down('Shift');
    try {
      await page.mouse.move(
        canvas.x + canvas.width * 0.65,
        canvas.y + canvas.height * 0.6
      );
      await page.mouse.down();
      await page.mouse.move(
        canvas.x + canvas.width * 0.65,
        canvas.y + canvas.height * 0.7,
        { steps: 10 }
      );
      await page.mouse.up();
    } finally {
      await page.keyboard.up('Shift');
    }
    await expect
      .poll(
        async () =>
          (await call('list_canvas', { docId })).results.filter(
            (r: { kind?: string; inkStyle?: string }) =>
              r.kind === 'brush' && r.inkStyle === 'marker'
          ).length
      )
      .toBe(2);
    expect(
      (await call('list_canvas', { docId })).results.some(
        (r: { text?: string }) => r.text?.includes('Router')
      )
    ).toBe(true);
  });
});

test('linked note widgets keep rendering and block selection in Note and Edgeless', async ({
  page,
  electronApp,
}) => {
  await withBridge(page, electronApp, async ({ names, call }, switches) => {
    for (const i of [1, 2]) await switches.nth(i).click();
    await expect.poll(names).toContain('create_view');
    const { docId: sourceDocId } = await call('create_document', {
      title: 'Linked demo source',
      text: 'Synchronized example',
    });
    const { databaseId } = await call('create_database', {
      docId: sourceDocId,
      title: 'Inventory example',
      columns: [{ name: 'RAM', type: 'number' }],
      rows: [{ title: 'Test server', values: [8] }],
    });
    const { docId } = await call('create_document', {
      title: 'Linked demo widgets',
      text: 'Example note',
    });
    const { blockId } = await call('create_view', {
      docId,
      sourceDocId,
      sourceBlockId: databaseId,
      layout: 'table',
    });
    await call('create_button', {
      docId,
      name: 'Add example',
      color: 'teal',
      actions: [{ kind: 'insertAction', body: 'Clicked' }],
    });
    await page.keyboard.press('Escape');
    await clickSideBarAllPageButton(page);
    await getPageByTitle(page, 'Linked demo widgets').click();
    const block = page.locator(
      'affine-linked-data[data-block-id="' + blockId + '"]'
    );
    await expect(block).toBeVisible();
    await expect(block).toContainText('Inventory example');
    await block.locator('header strong').click();
    await expect
      .poll(async () => block.evaluate(el => (el as any).selected$.value))
      .toBe(true);
    await page.waitForTimeout(300);
    expect(await block.evaluate(el => (el as any).selected$.value)).toBe(true);
    await block.locator('input[type="search"]').fill('Test server');
    await expect(block.locator('input[type="search"]')).toHaveValue(
      'Test server'
    );
    await page.getByTestId('switch-edgeless-mode-button').click();
    const canvas = page.locator('affine-edgeless-root');
    await expect(canvas).toBeVisible();
    await expect(canvas.locator('affine-linked-data')).toContainText(
      'Inventory example'
    );
    await expect(canvas.locator('affine-action-button')).toContainText(
      'Add example'
    );
    await expect(canvas.locator('affine-linked-data')).toBeVisible();
    const mask = canvas.locator('edgeless-note-mask .affine-note-mask').first();
    await mask.dblclick({ position: { x: 30, y: 30 } });
    const canvasBlock = canvas.locator('affine-linked-data');
    await canvasBlock.locator('header strong').click();
    await expect
      .poll(async () => canvasBlock.evaluate(el => (el as any).selected$.value))
      .toBe(true);
    await page.waitForTimeout(300);
    expect(await canvasBlock.evaluate(el => (el as any).selected$.value)).toBe(
      true
    );
  });
});

test('canvas export renders synced text, action buttons and sheet dashboards without leaking a removed source', async ({
  page,
  electronApp,
}) => {
  await withBridge(page, electronApp, async ({ names, call }, switches) => {
    for (const i of [1, 2, 3]) await switches.nth(i).click();
    await expect.poll(names).toContain('export_canvas');
    const { docId: sourceDocId } = await call('create_document', {
      title: 'Widget export source',
      text: 'Private source marker 145',
    });
    const { docId } = await call('create_document', {
      title: 'Widget export destination',
      text: 'Preview',
    });
    const { results } = await call('list_blocks', { docId: sourceDocId });
    const paragraph = results.find(
      (r: { text?: string; flavour: string }) =>
        r.flavour === 'affine:paragraph' &&
        r.text === 'Private source marker 145'
    );
    expect(paragraph).toBeDefined();
    await call('create_view', {
      docId,
      sourceDocId,
      sourceBlockId: paragraph.blockId,
      layout: 'sync',
    });
    await call('write_cells', {
      docId: sourceDocId,
      cells: [
        { cell: 'A1', value: 'Service' },
        { cell: 'B1', value: 'RAM' },
        { cell: 'A2', value: 'Server' },
        { cell: 'B2', value: 145 },
      ],
    });
    await call('create_view', {
      docId,
      sourceDocId,
      layout: 'dashboard',
      tiles: [
        {
          title: 'Sheet memory',
          field: 'B',
          operation: 'sum',
          display: 'metric',
        },
      ],
    });
    await call('create_button', {
      docId,
      name: 'Add sample',
      color: 'teal',
      actions: [{ kind: 'insertAction', body: 'Not in preview' }],
    });
    const read = async () => {
      const result = await call('export_canvas', { docId, format: 'svg' });
      return {
        xml: Buffer.from(result.data, 'base64').toString(),
        warnings: result.warnings,
      };
    };
    const rendered = await read();
    expect(rendered.xml).toContain('Private source marker 145');
    expect(rendered.xml).toContain('Sheet memory');
    expect(rendered.xml).toContain('Add sample');
    expect(rendered.xml).not.toContain('Not in preview');
    expect(rendered.warnings).toEqual([]);
    await call('trash_document', {
      docId: sourceDocId,
      expectedTitle: 'Widget export source',
    });
    const removed = await read();
    expect(removed.xml).not.toContain('Private source marker 145');
    expect(removed.xml).not.toContain('Sheet memory');
    expect(removed.xml).toContain('Add sample');
    expect(
      removed.warnings.filter(
        (w: { code: string }) => w.code === 'LINKED_SOURCE_UNAVAILABLE'
      )
    ).toHaveLength(2);
  });
});
