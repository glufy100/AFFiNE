import { test } from '@affine-test/kit/playwright';
import {
  setViewportCenter,
  setViewportZoom,
} from '@affine-test/kit/utils/editor';
import {
  clickNewPageButton,
  waitForEditorLoad,
} from '@affine-test/kit/utils/page-logic';
import type {
  ConnectorElementModel,
  ShapeElementModel,
} from '@blocksuite/affine/model';
import { expect, type Page } from '@playwright/test';

async function newCanvas(page: Page, title: string) {
  await clickNewPageButton(page, title);
  await page.locator('doc-title .inline-editor').first().press('Enter');
  await page.getByTestId('switch-edgeless-mode-button').click();
  await expect(page.locator('affine-edgeless-root')).toBeVisible();
  return page.url();
}

test('two linked group instances share canonical edits and authorized sheet values and clear projections when sources are trashed', async ({
  page,
  context,
}) => {
  test.setTimeout(120000);
  await page.goto('/');
  await waitForEditorLoad(page);
  const original = await newCanvas(page, 'Lab component source');
  const fixture = await page.evaluate(() => {
    const surface = document.querySelector(
      'affine-edgeless-root'
    )?.surfaceBlockModel;
    if (!surface) throw new Error('Missing canvas');
    const a = surface.addElement({
      type: 'shape',
      shapeType: 'rect',
      xywh: '[1400,500,150,100]',
      text: 'Router original',
    });
    const b = surface.addElement({
      type: 'shape',
      shapeType: 'rect',
      xywh: '[1600,500,150,100]',
      text: 'Switch original',
    });
    surface.addElement({
      type: 'shape',
      shapeType: 'rect',
      xywh: '[1850,500,150,100]',
      text: 'Excluded neighbor',
    });
    const link = surface.addElement({
      type: 'connector',
      mode: 0,
      source: { id: a, position: [1, 0.5] },
      target: { id: b, position: [0, 0.5] },
    });
    const group = surface.addElement({
      type: 'group',
      title: 'Lab components',
      children: { [a]: true, [b]: true, [link]: true },
    });
    return { group, shape: a, edge: link, doc: surface.store.id };
  });

  const destination = await newCanvas(page, 'Lab component destination');
  const tool = page.getByLabel('Place linked component', { exact: true });
  const instances = page.locator('affine-component-instance');
  const add = async (center: [number, number]) => {
    await setViewportZoom(page, 1);
    await setViewportCenter(page, center);
    await expect(tool).toBeVisible();
    await tool.click();
    const picker = instances.filter({
      has: page.getByLabel('Choose source page', { exact: true }),
    });
    await expect(picker).toHaveCount(1);
    const placementId = await picker.getAttribute('data-block-id');
    expect(placementId).toBeTruthy();
    const placement = instances.and(
      page.locator(`[data-block-id='${placementId}']`)
    );
    const source = placement.getByLabel('Choose source page', { exact: true });
    await expect(
      source.locator('option', { hasText: 'Lab component source' })
    ).toBeAttached();
    await source.selectOption(fixture.doc);
    await placement
      .getByRole('button', { name: 'Lab components', exact: true })
      .click();
    await expect(placement.locator('svg.projection')).toBeVisible();
  };
  await add([1300, 500]);
  await add([1900, 500]);
  await setViewportZoom(page, 0.75);
  await setViewportCenter(page, [1600, 500]);
  await expect(instances).toHaveCount(2);
  await expect(instances.first().locator('svg.projection')).toContainText(
    'Router original'
  );
  await expect(instances.last().locator('svg.projection')).toContainText(
    'Router original'
  );
  expect((await instances.allTextContents()).join(' ')).not.toContain(
    'Excluded neighbor'
  );
  const first = instances.first();
  await first.getByRole('button', { name: 'Edit labels', exact: true }).click();
  await first
    .getByRole('button', { name: 'Router original', exact: true })
    .click();
  await first
    .getByRole('textbox', { name: 'Edit labels', exact: true })
    .fill('Updated router');
  await first.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(instances.first().locator('svg.projection')).toContainText(
    'Updated router'
  );
  await expect(instances.last().locator('svg.projection')).toContainText(
    'Updated router'
  );

  // Style changes go through the same authorized canonical group member,
  // not the local SVG or the independently placed instance geometry.
  await first
    .getByRole('button', { name: 'Edit properties', exact: true })
    .click();
  await first
    .getByRole('button', { name: 'Updated router · Fill color', exact: true })
    .click();
  await first
    .getByRole('textbox', { name: 'Fill color', exact: true })
    .fill('#123456');
  await first.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(
    instances.locator('svg.projection rect[fill="#123456"]')
  ).toHaveCount(2);
  await first
    .getByRole('button', { name: 'Updated router · Border color', exact: true })
    .click();
  await first
    .getByRole('textbox', { name: 'Border color', exact: true })
    .fill('#abcdef');
  await first.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(
    instances.locator('svg.projection rect[stroke="#abcdef"]')
  ).toHaveCount(2);
  await first
    .getByRole('button', {
      name: 'Updated router · Border thickness',
      exact: true,
    })
    .click();
  await first
    .getByRole('spinbutton', { name: 'Border thickness', exact: true })
    .fill('7');
  await first.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(
    instances.locator(
      'svg.projection g[stroke-width="7"] rect[stroke="#abcdef"]'
    )
  ).toHaveCount(2);
  await first
    .getByRole('button', {
      name: 'Updated router · Fill visibility',
      exact: true,
    })
    .click();
  await first
    .getByRole('combobox', { name: 'Fill visibility', exact: true })
    .selectOption('false');
  await first.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(
    instances.locator('svg.projection rect[fill="#123456"]')
  ).toHaveCount(0);
  await first
    .getByRole('button', {
      name: 'Updated router · Fill visibility',
      exact: true,
    })
    .click();
  await first
    .getByRole('combobox', { name: 'Fill visibility', exact: true })
    .selectOption('true');
  await first.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(
    instances.locator('svg.projection rect[fill="#123456"]')
  ).toHaveCount(2);

  // Change the source's geometry without resizing the two placed instances.
  // The connector follows the moved endpoint using its native store watcher.
  const placementBounds = () =>
    instances.evaluateAll(elements =>
      elements
        .map(
          element =>
            (element as HTMLElement & { model: { props: { xywh: string } } })
              .model.props.xywh
        )
        .sort()
    );
  const originalPlacements = await placementBounds();
  await first
    .getByRole('button', { name: 'Edit source geometry', exact: true })
    .click();
  await first
    .getByRole('button', { name: 'Updated router', exact: true })
    .click();
  for (const [name, value] of [
    ['Source X', '1420'],
    ['Source Y', '530'],
    ['Source width', '170'],
    ['Source height', '120'],
  ] as const) {
    await first.getByRole('spinbutton', { name, exact: true }).fill(value);
  }
  await first.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(
    instances.locator(
      'svg.projection rect[fill="#123456"][x="1420"][y="530"][width="170"][height="120"]'
    )
  ).toHaveCount(2);
  await expect(
    instances.locator('svg.projection polyline[points="1590,590 1600,550"]')
  ).toHaveCount(2);
  expect(await placementBounds()).toEqual(originalPlacements);

  // Read the canonical fixture in a separate same-workspace tab. The
  // production picker/edit path above never copies the source payload.
  const originalTab = await context.newPage();
  await originalTab.goto(original);
  await expect(originalTab.locator('affine-edgeless-root')).toBeVisible({
    timeout: 15000,
  });
  const readOriginal = () =>
    originalTab.evaluate(({ shape, edge }) => {
      const surface = document.querySelector(
        'affine-edgeless-root'
      )?.surfaceBlockModel;
      const model = surface?.getElementById(shape) as ShapeElementModel | null;
      const connector = surface?.getElementById(
        edge
      ) as ConnectorElementModel | null;
      return (
        model &&
        connector && {
          label: model.text?.toString(),
          fill: model.fillColor,
          filled: model.filled,
          stroke: model.strokeColor,
          width: model.strokeWidth,
          xywh: model.xywh,
          wireStart: [
            connector.absolutePath[0]?.[0],
            connector.absolutePath[0]?.[1],
          ],
        }
      );
    }, fixture);
  await expect.poll(readOriginal).toEqual({
    label: 'Updated router',
    fill: '#123456',
    filled: true,
    stroke: '#abcdef',
    width: 7,
    xywh: '[1420,530,170,120]',
    wireStart: [1590, 590],
  });
  await page.reload();
  await expect(page.locator('affine-edgeless-root')).toBeVisible();
  await setViewportZoom(page, 0.75);
  await setViewportCenter(page, [1600, 500]);
  await expect(instances).toHaveCount(2);
  await expect(instances.first().locator('svg.projection')).toContainText(
    'Updated router'
  );
  await expect(instances.last().locator('svg.projection')).toContainText(
    'Updated router'
  );
  await expect(
    instances.locator('svg.projection rect[fill="#123456"][stroke="#abcdef"]')
  ).toHaveCount(2);
  await expect(
    instances.locator(
      'svg.projection rect[fill="#123456"][x="1420"][y="530"][width="170"][height="120"]'
    )
  ).toHaveCount(2);
  expect(await placementBounds()).toEqual(originalPlacements);
  expect(page.url()).toBe(destination);

  // Third-source bindings are fixture metadata on the original group only.
  // The placed instances must independently observe that named sheet, without
  // copying values or opening a transitive range in the destination document.
  const sheetTab = await context.newPage();
  await sheetTab.goto(original);
  await expect(sheetTab.locator('affine-edgeless-root')).toBeVisible({
    timeout: 15000,
  });
  await newCanvas(sheetTab, 'Lab component data');
  const sheetId = await sheetTab.evaluate(() => {
    const store = document.querySelector('affine-edgeless-root')
      ?.surfaceBlockModel?.store;
    if (!store) throw new Error('Missing sheet store');
    const data = store.spaceDoc.getMap<string>('affine:spreadsheet');
    store.spaceDoc.transact(() => {
      data.set('A1', '42');
      data.set('B1', '#654321');
      data.set('C1', '=A1*2');
      data.set('D1', '5');
    });
    return store.id;
  });
  const destinationState = () =>
    page.evaluate(() => {
      const store = document.querySelector('affine-edgeless-root')
        ?.surfaceBlockModel?.store;
      if (!store) throw new Error('Missing destination');
      return JSON.stringify(store.spaceDoc.toJSON());
    });
  const beforeLive = await destinationState();
  await originalTab.evaluate(
    ({ fixture, sheetId }) => {
      const store = document.querySelector('affine-edgeless-root')
        ?.surfaceBlockModel?.store;
      if (!store) throw new Error('Missing source store');
      const data = store.spaceDoc.getMap<string>('affine:spreadsheet');
      store.spaceDoc.transact(() => {
        data.set(
          'shape-label:' + fixture.shape,
          JSON.stringify({ sourceDocId: sheetId, cell: 'A1' })
        );
        data.set(
          'shape-style:' + fixture.shape + ':fillColor',
          JSON.stringify({ sourceDocId: sheetId, cell: 'B1' })
        );
        data.set(
          'connector-label:' + fixture.edge,
          JSON.stringify({ sourceDocId: sheetId, cell: 'C1' })
        );
        data.set(
          'connector-style:' + fixture.edge + ':strokeWidth',
          JSON.stringify({ sourceDocId: sheetId, cell: 'D1' })
        );
      });
    },
    { fixture, sheetId }
  );
  for (const placement of [instances.first(), instances.last()]) {
    await expect(placement.locator('svg.projection')).toContainText('42');
    await expect(placement.locator('svg.projection')).toContainText('84');
    await expect(
      placement.locator('svg.projection rect[fill="#654321"]')
    ).toHaveCount(1);
    await expect(
      placement.locator('svg.projection polyline[stroke-width="5"]')
    ).toHaveCount(1);
    await expect(
      placement.getByText(
        'Linked values follow the source spreadsheet. Protected cells and formulas are read-only.'
      )
    ).toBeVisible();
  }
  await sheetTab.evaluate(() => {
    const data = document
      .querySelector('affine-edgeless-root')
      ?.surfaceBlockModel?.store.spaceDoc.getMap<string>('affine:spreadsheet');
    data?.set('A1', '43');
  });
  for (const placement of [instances.first(), instances.last()]) {
    await expect(placement.locator('svg.projection')).toContainText('43');
    await expect(placement.locator('svg.projection')).toContainText('86');
  }
  // The component's shared-cell editor writes the literal canonical source,
  // never its fallback or formula. Typed styles follow the same source route.
  const linkedEditor = instances.first();
  await linkedEditor
    .getByRole('button', { name: 'Edit linked values', exact: true })
    .click();
  await expect(
    linkedEditor.getByRole('button', { name: '86 · Edit labels', exact: true })
  ).toBeDisabled();
  await linkedEditor
    .getByRole('button', { name: '43 · Edit labels', exact: true })
    .click();
  const cellInput = linkedEditor.getByRole('textbox', {
    name: 'Source cell value',
    exact: true,
  });
  await expect(cellInput).toHaveValue('43');
  await cellInput.fill('44');
  await linkedEditor.getByRole('button', { name: 'Save', exact: true }).click();
  for (const placement of [instances.first(), instances.last()]) {
    await expect(placement.locator('svg.projection')).toContainText('44');
    await expect(placement.locator('svg.projection')).toContainText('88');
  }
  const cell = (key: string) =>
    sheetTab.evaluate(
      key =>
        document
          .querySelector('affine-edgeless-root')
          ?.surfaceBlockModel?.store.spaceDoc.getMap<string>(
            'affine:spreadsheet'
          )
          .get(key),
      key
    );
  await expect.poll(() => cell('A1')).toBe('44');
  await linkedEditor
    .getByRole('button', { name: '44 · Fill color', exact: true })
    .click();
  await cellInput.fill('#112233');
  await linkedEditor.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(
    instances.locator('svg.projection rect[fill="#112233"]')
  ).toHaveCount(2);
  await expect.poll(() => cell('B1')).toBe('#112233');
  await sheetTab.evaluate(() =>
    document
      .querySelector('affine-edgeless-root')
      ?.surfaceBlockModel?.store.spaceDoc.getMap('affine:spreadsheet')
      .set('authority:B1', 'sheet')
  );
  await expect(
    linkedEditor.getByRole('button', { name: '44 · Fill color', exact: true })
  ).toBeDisabled();
  // Start a draft before source trash. It must disappear with the lease,
  // without writing the unsaved input to any document.
  await linkedEditor
    .getByRole('button', { name: '44 · Edit labels', exact: true })
    .click();
  await cellInput.fill('Unsaved draft');
  expect(await destinationState()).toBe(beforeLive);
  await sheetTab.getByTestId('header-dropDownButton').click();
  await sheetTab.getByTestId('editor-option-menu-delete').click();
  await sheetTab
    .getByRole('dialog', { name: 'Delete doc?' })
    .getByRole('button', { name: 'Delete', exact: true })
    .click();
  for (const placement of [instances.first(), instances.last()]) {
    await expect(placement.locator('svg.projection')).toContainText(
      'Updated router'
    );
    await expect(
      placement.locator('svg.projection rect[fill="#123456"]')
    ).toHaveCount(1);
    await expect(
      placement.locator('svg.projection rect[fill="#654321"]')
    ).toHaveCount(0);
    await expect(
      placement.getByText(
        'Some linked values are unavailable; authored fallbacks are shown.'
      )
    ).toBeVisible();
  }
  await expect(cellInput).toHaveCount(0);
  expect(await destinationState()).toBe(beforeLive);
  await sheetTab.close();

  // Move only the fictitious source page into the trash through the real
  // document lifecycle UI. Both mounted previews must lose source content.
  await originalTab.getByTestId('header-dropDownButton').click();
  await originalTab.getByTestId('editor-option-menu-delete').click();
  await originalTab
    .getByRole('dialog', { name: 'Delete doc?' })
    .getByRole('button', { name: 'Delete', exact: true })
    .click();
  await expect(instances.first().getByRole('status')).toContainText(
    'Source unavailable'
  );
  await expect(instances.last().getByRole('status')).toContainText(
    'Source unavailable'
  );
  await expect(instances.locator('svg.projection')).toHaveCount(0);
  expect((await instances.allTextContents()).join(' ')).not.toContain(
    'Updated router'
  );
  await originalTab.close();
});

test('document duplicate preserves native group instance references and bounds, with a paged source picker', async ({
  page,
}) => {
  test.setTimeout(120000);
  await page.goto('/');
  await waitForEditorLoad(page);
  await newCanvas(page, 'External component source');
  const external = await page.evaluate(() => {
    const surface = document.querySelector(
      'affine-edgeless-root'
    )?.surfaceBlockModel;
    if (!surface) throw new Error('Missing external canvas');
    const shape = surface.addElement({
      type: 'shape',
      shapeType: 'rect',
      xywh: '[1400,500,150,100]',
      text: 'External',
    });
    const group = surface.addElement({
      type: 'group',
      title: 'External definition',
      children: { [shape]: true },
    });
    return { doc: surface.store.id, group };
  });
  const original = await newCanvas(page, 'Local component source');
  const local = await page.evaluate(() => {
    const surface = document.querySelector(
      'affine-edgeless-root'
    )?.surfaceBlockModel;
    if (!surface) throw new Error('Missing local canvas');
    for (let i = 0; i < 40; i++) {
      const shape = surface.addElement({
        type: 'shape',
        shapeType: 'rect',
        xywh: '[' + (3000 + i * 160) + ',500,100,70]',
        text: 'Other',
      });
      surface.addElement({
        type: 'group',
        title: 'Other group ' + i,
        children: { [shape]: true },
      });
    }
    const shape = surface.addElement({
      type: 'shape',
      shapeType: 'rect',
      xywh: '[1400,500,150,100]',
      text: 'Local original',
    });
    const group = surface.addElement({
      type: 'group',
      title: 'Local definition',
      children: { [shape]: true },
    });
    return { doc: surface.store.id, group, shape };
  });
  const tool = page.getByLabel('Place linked component', { exact: true });
  const instances = page.locator('affine-component-instance');
  const add = async (
    center: [number, number],
    docId: string,
    title: string,
    paginated = false
  ) => {
    await setViewportZoom(page, 1);
    await setViewportCenter(page, center);
    await tool.click();
    const picker = instances.filter({
      has: page.getByLabel('Choose source page', { exact: true }),
    });
    await expect(picker).toHaveCount(1);
    const id = await picker.getAttribute('data-block-id');
    const instance = instances.and(
      page.locator("[data-block-id='" + id + "']")
    );
    await instance
      .getByLabel('Choose source page', { exact: true })
      .selectOption(docId);
    if (paginated) {
      await expect(
        instance.getByRole('button', { name: 'More groups', exact: true })
      ).toBeVisible();
      await expect(
        instance.getByRole('button', { name: title, exact: true })
      ).toHaveCount(0);
      await instance
        .getByRole('button', { name: 'More groups', exact: true })
        .click();
      await expect(
        instance.getByRole('button', { name: 'Previous groups', exact: true })
      ).toBeVisible();
    }
    await instance.getByRole('button', { name: title, exact: true }).click();
    await expect(instance.locator('svg.projection')).toBeVisible();
  };
  await add([1300, 500], local.doc, 'Local definition', true);
  await add([1900, 500], external.doc, 'External definition');
  await setViewportZoom(page, 0.75);
  await setViewportCenter(page, [1600, 500]);
  const references = () =>
    page.evaluate(() => {
      const store = document.querySelector('affine-edgeless-root')
        ?.surfaceBlockModel?.store;
      if (!store) throw new Error('Missing canvas');
      return {
        doc: store.id,
        instances: store
          .getModelsByFlavour('affine:component-instance')
          .map(model => {
            const props = model.props as {
              source: { docId: string; groupId: string; workspaceId: string };
              xywh: string;
            };
            return { source: props.source, bounds: props.xywh };
          }),
      };
    });
  const before = await references();
  expect(before.instances).toHaveLength(2);
  await page.getByTestId('header-dropDownButton').click();
  await page.getByTestId('editor-option-menu-duplicate').press('Enter');
  await page.waitForURL(url => url.href !== original);
  await waitForEditorLoad(page);
  if (!(await page.locator('affine-edgeless-root').count()))
    await page.getByTestId('switch-edgeless-mode-button').click();
  await expect(page.locator('affine-edgeless-root')).toBeVisible({
    timeout: 15000,
  });
  await setViewportZoom(page, 0.75);
  await setViewportCenter(page, [1600, 500]);
  await expect(instances).toHaveCount(2);
  const copy = await references();
  expect(copy.doc).not.toBe(before.doc);
  expect(copy.instances.map(item => item.bounds)).toEqual(
    before.instances.map(item => item.bounds)
  );
  expect(copy.instances.map(item => item.source)).toEqual(
    before.instances.map(item =>
      item.source.docId === local.doc
        ? { ...item.source, docId: copy.doc }
        : item.source
    )
  );
  await expect(instances.filter({ hasText: 'Local original' })).toHaveCount(1);
  await expect(instances.filter({ hasText: 'External' })).toHaveCount(1);
  const localId = await instances
    .filter({ hasText: 'Local original' })
    .getAttribute('data-block-id');
  const localInstance = instances.and(
    page.locator("[data-block-id='" + localId + "']")
  );
  await localInstance
    .getByRole('button', { name: 'Edit labels', exact: true })
    .click();
  await localInstance
    .getByRole('button', { name: 'Local original', exact: true })
    .click();
  await localInstance
    .getByRole('textbox', { name: 'Edit labels', exact: true })
    .fill('Clone only');
  await localInstance
    .getByRole('button', { name: 'Save', exact: true })
    .click();
  await expect(localInstance.locator('svg.projection')).toContainText(
    'Clone only'
  );
  await page.goto(original);
  await expect(page.locator('affine-edgeless-root')).toBeVisible({
    timeout: 15000,
  });
  await setViewportZoom(page, 0.75);
  await setViewportCenter(page, [1600, 500]);
  await expect(instances.filter({ hasText: 'Local original' })).toHaveCount(1);
  await expect(instances.filter({ hasText: 'Clone only' })).toHaveCount(0);
  // A locked instance with an invalid foreign-workspace reference cannot be
  // repaired from its picker. It must display unavailable rather than an
  // unending source-loading status.
  const invalid = await page.evaluate(() => {
    const surface = document.querySelector(
      'affine-edgeless-root'
    )?.surfaceBlockModel;
    if (!surface) throw new Error('Missing source canvas');
    return surface.store.addBlock(
      'affine:component-instance',
      {
        xywh: '[2550,350,480,320]',
        lockedBySelf: true,
        source: {
          workspaceId: 'foreign-workspace',
          docId: 'irrelevant',
          groupId: 'irrelevant',
        },
      },
      surface.id
    );
  });
  await setViewportCenter(page, [2750, 500]);
  const locked = instances.and(
    page.locator("[data-block-id='" + invalid + "']")
  );
  await expect(locked.getByRole('status')).toContainText('Source unavailable');
  await expect(locked.getByText('Loading source…')).toHaveCount(0);
});
