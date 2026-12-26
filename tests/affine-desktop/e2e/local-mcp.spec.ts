import { spawn } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

import { test } from '@affine-test/kit/electron';
import { getPageByTitle } from '@affine-test/kit/utils/page-logic';
import { clickSideBarAllPageButton } from '@affine-test/kit/utils/sidebar';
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
