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
  // produced by MCP; there is not yet a native range-link creation chooser.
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
  // Remove the pinned row. The other stays in its original destination slot.
  await page.goto(sourceUrl);
  await waitForEditorLoad(page);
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
