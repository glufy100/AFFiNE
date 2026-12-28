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

test('two linked group instances share canonical label, style and geometry edits and clear the projection when the source is trashed', async ({
  page,
  context,
}) => {
  test.setTimeout(90000);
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
  await expect(originalTab.locator('affine-edgeless-root')).toBeVisible();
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
