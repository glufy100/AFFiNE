import { test } from '@affine-test/kit/playwright';
import {
  clickNewPageButton,
  waitForEditorLoad,
} from '@affine-test/kit/utils/page-logic';
import { expect } from '@playwright/test';

type TestBlock = {
  id: string;
  children: TestBlock[];
  flavour: string;
  props: {
    columns: { id: string; name: string; type: string }[];
    title?: { toString(): string };
  };
};
type TestStore = {
  id: string;
  workspace: { id: string };
  spaceDoc: {
    getMap: (name: string) => Map<string, string>;
    transact: (change: () => void) => void;
  };
  getModelById(id: string): TestBlock | null;
  addBlock(flavour: string, props: unknown, parent: TestBlock): string;
  moveBlocks(blocks: TestBlock[], parent: TestBlock, target: TestBlock): void;
  deleteBlock(model: TestBlock): void;
};
type BlockElement = Element & { model: TestBlock; store: TestStore };

test('a pinned database relation recalculates visible sheet, chart and dashboard, without retargeting on row changes', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await waitForEditorLoad(page);
  const sourceUrl = page.url();
  // The isolated demo workspace is fictional. Seed the same ID-only relation
  // produced by MCP and the native relation picker, testing actual placement edits.
  const source = await page
    .locator('affine-database')
    .first()
    .evaluate(el => {
      const { model, store } = el as unknown as BlockElement;
      const cost = model.props.columns.find(
        c => c.name === 'Cost' && c.type === 'number'
      );
      const booked = model.props.columns.find(
        c => c.name === 'Booked' && c.type === 'checkbox'
      );
      if (!cost || !booked || model.children.length !== 2)
        throw new Error('Demo budget missing');
      return {
        docId: store.id,
        dbId: model.id,
        rows: model.children.map(r => r.id),
        columns: [cost.id, booked.id],
      };
    });
  await clickNewPageButton(page, 'Pinned budget');
  await waitForEditorLoad(page);
  const destinationUrl = page.url();
  await page.locator('affine-page-root').evaluate((el, source) => {
    const { model, store } = el as unknown as BlockElement;
    const note = model.children.find(child => child.flavour === 'affine:note');
    if (!note) throw new Error('Note missing');
    const map = store.spaceDoc.getMap('affine:spreadsheet');
    store.spaceDoc.transact(() => {
      map.set(
        'link:A1:B3',
        JSON.stringify({
          range: 'A1:B3',
          sourceDocId: source.docId,
          databaseId: source.dbId,
          rowIds: [source.rows[1], source.rows[0]],
          columns: source.columns,
          header: true,
        })
      );
      map.set('C1', '=SUM(A2:A3)');
      map.set('D1', 'Independent');
      map.set('D2', '7');
      map.set('D3', '8');
      store.addBlock(
        'affine:linked-data',
        {
          kind: 'database',
          layout: 'dashboard',
          source: {
            workspaceId: store.workspace.id,
            docId: store.id,
            blockId: '',
            sheet: true,
          },
          tiles: [
            {
              id: 'cost',
              title: 'Pinned total',
              display: 'metric',
              operation: 'sum',
              field: 'A',
              group: '',
              color: 'blue',
              wide: false,
            },
            {
              id: 'independent',
              title: 'Independent total',
              display: 'metric',
              operation: 'sum',
              field: 'D',
              group: '',
              color: 'teal',
              wide: false,
            },
          ],
        },
        note
      );
      store.addBlock(
        'affine:chart',
        {
          sourceMode: 'sheet',
          linkedChart: {
            title: 'Pinned cost chart',
            type: 'number',
            labels: '',
            values: 'A2:A3',
            aggregation: 'sum',
          },
        },
        note
      );
    });
  }, source);
  const sheetButton = page.getByTestId('switch-spreadsheet-mode-button');
  const noteButton = page.getByTestId('switch-page-mode-button');
  const sheet = page.getByRole('region', { name: 'Document spreadsheet' });
  const cell = (address: string) =>
    sheet.locator(`[data-address="${address}"]`);
  const cost = page.locator('.dash-grid article[aria-label="Pinned total"]');
  const independent = page.locator(
    '.dash-grid article[aria-label="Independent total"]'
  );
  const chart = page.locator('affine-chart-block').first();
  await sheetButton.click();
  await expect(cell('A2')).toHaveText('8');
  await expect(cell('A3')).toHaveText('12');
  await expect(cell('C1')).toHaveText('20');
  await noteButton.click();
  await expect(cost.locator('output')).toHaveText('20');
  await expect(independent.locator('output')).toHaveText('15');
  await expect(chart).toContainText('20');
  // Reorder a real source row through the native store, then edit it in
  // the real native number property editor. Revisit the relation/UI.
  await page.goto(sourceUrl);
  await waitForEditorLoad(page);
  const native = page.locator('affine-database').first();
  await native.evaluate((el, source) => {
    const { model, store } = el as unknown as BlockElement;
    const second = store.getModelById(source.rows[1]);
    const first = store.getModelById(source.rows[0]);
    if (!second || !first) throw new Error('Source rows unavailable');
    store.moveBlocks([second], model, first);
  }, source);
  const nativeCost = native.locator('affine-database-number-cell').first();
  await nativeCost.dblclick();
  const nativeInput = nativeCost.locator('input');
  await nativeInput.press('ControlOrMeta+A');
  await nativeInput.press('9');
  await expect(nativeInput).toHaveValue('9');
  await nativeInput.press('Enter');
  await expect(nativeCost).toHaveText('9');
  // A real local durability boundary, not an arbitrary delay.
  await page.evaluate(async docId => {
    const workspace = (
      window as typeof window & {
        currentWorkspace?: {
          engine: {
            doc: {
              waitForUpdated: (id: string, abort: AbortSignal) => Promise<void>;
            };
          };
        };
      }
    ).currentWorkspace;
    if (!workspace) throw new Error('Workspace unavailable');
    await workspace.engine.doc.waitForUpdated(
      docId,
      AbortSignal.timeout(15000)
    );
  }, source.docId);
  await page.goto(destinationUrl);
  await waitForEditorLoad(page);
  await expect(cost.locator('output')).toHaveText('21');
  await expect(chart).toContainText('21');
  await sheetButton.click();
  await expect(cell('A2')).toHaveText('9');
  await expect(cell('A3')).toHaveText('12');
  await expect(cell('C1')).toHaveText('21');

  // Real sheet editor writes the canonical native DB number, not the linked
  // Y.Map. The source-exclusive button is local and distinguishes placements.
  await cell('A2').dblclick();
  const sheetInput = sheet.getByLabel('Edit A2');
  await sheetInput.press('ControlOrMeta+A');
  await sheetInput.press('1');
  await sheetInput.press('0');
  await expect(sheetInput).toHaveValue('10');
  await sheetInput.press('Enter');
  await expect(cell('A2')).toHaveText('10');
  await expect(cell('C1')).toHaveText('22');
  await cell('A2').click();
  const sheetLock = page.getByRole('button', {
    name: 'Source of truth',
    exact: true,
  });
  await sheetLock.click();
  await expect(sheetLock).toHaveAttribute('aria-pressed', 'true');

  await page.getByTestId('switch-edgeless-mode-button').click();
  const canvas = page.locator('affine-edgeless-root');
  await page
    .locator('[data-spreadsheet-drag-handle=true]')
    .dragTo(canvas.locator('.edgeless-background'), {
      targetPosition: { x: 120, y: 145 },
    });
  const embedded = canvas.getByRole('region', {
    name: 'Spreadsheet on canvas',
  });
  await expect(embedded).toBeVisible();
  const embeddedCell = embedded.locator('[data-address="A2"]');
  await expect(embeddedCell).toHaveText('10');
  await embeddedCell.click();
  await expect(embedded.getByLabel('Value or formula')).not.toBeEditable();
  const embeddedLock = embedded.getByRole('button', {
    name: 'Source of truth',
    exact: true,
  });
  await embeddedLock.click();
  await expect(embeddedLock).toHaveAttribute('aria-pressed', 'true');
  await embeddedCell.dblclick();
  const embeddedInput = embedded.getByLabel('Edit A2');
  await embeddedInput.press('ControlOrMeta+A');
  await embeddedInput.press('1');
  await embeddedInput.press('1');
  await expect(embeddedInput).toHaveValue('11');
  await embeddedInput.press('Enter');
  await expect(embeddedCell).toHaveText('11');
  await embeddedCell.click();
  await embeddedLock.click();
  await expect(embeddedLock).toHaveAttribute('aria-pressed', 'false');
  await noteButton.click();
  await expect(cost.locator('output')).toHaveText('23');
  await expect(chart).toContainText('23');
  // Actual chart Data tabs are distinct representations of the same pinned
  // native value. Seed only chart definition/placement, as MCP would.
  await page.locator('affine-page-root').evaluate(el => {
    const { store } = el as unknown as BlockElement;
    const map = store.spaceDoc.getMap('affine:spreadsheet');
    map.set(
      'chart:pinned-card',
      JSON.stringify({
        kind: 'range',
        options: {
          title: 'Pinned card',
          type: 'number',
          labels: '',
          values: 'A2:A3',
          aggregation: 'sum',
        },
      })
    );
    map.set(
      'sheet:chart:pinned-card',
      JSON.stringify({ x: 280, y: 80, width: 440, height: 280 })
    );
    map.set(
      'canvas:chart:pinned-card',
      JSON.stringify({ x: 20, y: 20, width: 440, height: 280 })
    );
  });
  const chartValue = (scope: typeof chart) =>
    scope.getByRole('textbox', { name: 'Value · A2', exact: true });
  const chartLock = (scope: typeof chart) =>
    scope.getByRole('button', {
      name: 'Source of truth · Value · A2',
      exact: true,
    });
  async function editChart(scope: typeof chart, next: string) {
    const input = chartValue(scope);
    await input.click();
    await expect(input).toBeFocused();
    await input.press('ControlOrMeta+A');
    await input.press(next[0]);
    await input.press(next[1]);
    await expect(input).toHaveValue(next);
    await input.press('Enter');
    await expect(input).toHaveValue(next);
  }
  await chart.getByRole('tab', { name: 'Data' }).click();
  await expect(chartValue(chart)).toHaveValue('11');
  await chartLock(chart).click();
  await expect(chartLock(chart)).toHaveAttribute('aria-pressed', 'true');
  await editChart(chart, '12');
  await expect(cost.locator('output')).toHaveText('24');

  await sheetButton.click();
  const sheetCard = sheet.locator('[data-chart-key="chart:pinned-card"]');
  await expect(sheetCard).toBeVisible();
  await sheetCard.getByRole('tab', { name: 'Data' }).click();
  await expect(chartValue(sheetCard)).toHaveCount(0);
  await chartLock(sheetCard).click();
  await expect(chartLock(sheetCard)).toHaveAttribute('aria-pressed', 'true');
  await editChart(sheetCard, '13');
  await expect(cell('C1')).toHaveText('25');

  await page.getByTestId('switch-edgeless-mode-button').click();
  const canvasCard = canvas.locator('[data-chart-key="chart:pinned-card"]');
  await expect(canvasCard).toBeVisible();
  await canvasCard.getByRole('tab', { name: 'Data' }).click();
  await expect(chartValue(canvasCard)).toHaveCount(0);
  await chartLock(canvasCard).click();
  await expect(chartLock(canvasCard)).toHaveAttribute('aria-pressed', 'true');
  await editChart(canvasCard, '14');
  await chartLock(canvasCard).click();
  await expect(chartLock(canvasCard)).toHaveAttribute('aria-pressed', 'false');
  await noteButton.click();
  await expect(cost.locator('output')).toHaveText('26');
  await chart.getByRole('tab', { name: 'Chart' }).click();
  await expect(chart).toContainText('26');
  await page.evaluate(async docId => {
    const workspace = (
      window as typeof window & {
        currentWorkspace?: {
          engine: {
            doc: {
              waitForUpdated: (id: string, abort: AbortSignal) => Promise<void>;
            };
          };
        };
      }
    ).currentWorkspace;
    if (!workspace) throw new Error('Workspace unavailable');
    await workspace.engine.doc.waitForUpdated(
      docId,
      AbortSignal.timeout(15000)
    );
  }, source.docId);

  // Remove the pinned row. The other stays in its original destination slot.
  await page.goto(sourceUrl);
  await waitForEditorLoad(page);
  await expect(nativeCost).toHaveText('14');
  await native.evaluate((el, source) => {
    const { store } = el as unknown as BlockElement;
    const row = store.getModelById(source.rows[1]);
    if (!row) throw new Error('Source row missing');
    store.deleteBlock(row);
  }, source);
  await expect(native).not.toContainText('Music');
  await page.evaluate(async docId => {
    const workspace = (
      window as typeof window & {
        currentWorkspace?: {
          engine: {
            doc: {
              waitForUpdated: (id: string, abort: AbortSignal) => Promise<void>;
            };
          };
        };
      }
    ).currentWorkspace;
    if (!workspace) throw new Error('Workspace unavailable');
    await workspace.engine.doc.waitForUpdated(
      docId,
      AbortSignal.timeout(15000)
    );
  }, source.docId);
  await page.goto(destinationUrl);
  await waitForEditorLoad(page);
  await expect(cost).toContainText('Referenced data unavailable');
  await expect(cost.locator('output')).toHaveCount(0);
  await expect(independent.locator('output')).toHaveText('15');
  await expect(chart).toContainText('Referenced data unavailable');
  await sheetButton.click();
  await expect(cell('A2')).toHaveText('#REF!');
  await expect(cell('A3')).toHaveText('12');
  await expect(cell('C1')).toHaveText('#REF!');
  await noteButton.click();
  // Stored sheet has references, not the source values.
  expect(
    await page.locator('affine-page-root').evaluate(el => {
      const map = (el as unknown as BlockElement).store.spaceDoc.getMap(
        'affine:spreadsheet'
      );
      return { a2: map.has('A2'), a3: map.has('A3'), formula: map.get('C1') };
    })
  ).toEqual({ a2: false, a3: false, formula: '=SUM(A2:A3)' });
});
