import { expect, type Page } from '@playwright/test';

import { switchReadonly } from './utils/actions/click.js';
import { pressEnter, type, undoByKeyboard } from './utils/actions/keyboard.js';
import {
  enterPlaygroundRoom,
  focusRichText,
  initEmptyParagraphState,
} from './utils/actions/misc.js';
import { test } from './utils/playwright.js';

async function choose(page: Page, query: string, name: string) {
  await type(page, '/' + query);
  const first = page.locator('.slash-menu icon-button .text').first();
  await expect(first).toHaveText(name);
  await pressEnter(page);
  await expect(page.locator('.slash-menu')).toBeHidden();
}

test.beforeEach(async ({ page }) => {
  await enterPlaygroundRoom(page);
  await initEmptyParagraphState(page);
  await focusRichText(page);
});

test('place the current line in columns, resize, reorder and stack without losing text', async ({
  page,
}) => {
  await type(page, 'Alpha');
  await choose(page, '2col', '2 Columns');
  const columns = page.locator('affine-column');
  await expect(columns).toHaveCount(2);
  await expect(columns.first()).toContainText('Alpha');
  await columns.last().locator('rich-text').first().click();
  await type(page, 'Beta');
  await expect(columns.last()).toContainText('Beta');
  const width = () =>
    columns.first().evaluate(el => el.getBoundingClientRect().width);
  const before = await width();
  const bar = page.locator('.column-resize');
  const rect = (await bar.boundingBox())!;
  const x = rect.x + rect.width / 2;
  const y = rect.y + rect.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 50, y, { steps: 5 });
  await page.mouse.up();
  await expect.poll(width).toBeGreaterThan(before + 35);
  await columns.last().locator('.column-grip').dragTo(columns.first());
  await expect(columns.first()).toContainText('Beta');
  await expect(columns.last()).toContainText('Alpha');
  await page.getByRole('button', { name: 'Stack columns' }).click();
  await expect(columns).toHaveCount(0);
  const lines = page.locator('affine-note affine-paragraph');
  await expect(lines.nth(0)).toContainText('Beta');
  await expect(lines.nth(1)).toContainText('Alpha');
  await undoByKeyboard(page);
  await expect(columns).toHaveCount(2);
  await expect(columns.first()).toContainText('Beta');
  await expect(columns.last()).toContainText('Alpha');
});

test('a toggle folds its own body and preserves its content', async ({
  page,
}) => {
  await choose(page, 'depliant', 'Toggle');
  await type(page, 'Server');
  await pressEnter(page);
  await type(page, 'Details');
  const body = page.locator('affine-paragraph affine-paragraph').first();
  await expect(body).toContainText('Details');
  const toggle = page.locator('.affine-foldable .toggle-icon').first();
  await toggle.click();
  await expect(body).toBeHidden();
  await toggle.click();
  await expect(body).toBeVisible();
  await expect(body).toContainText('Details');
});

test('keyboard sizing survives a narrow viewport and a document snapshot', async ({
  page,
}) => {
  await choose(page, '3col', '3 Columns');
  const columns = page.locator('affine-column');
  await expect(columns).toHaveCount(3);
  const bar = page.locator('.column-resize').first();
  const width = () =>
    columns.first().evaluate(el => el.getBoundingClientRect().width);
  const before = await width();
  await bar.press('ArrowRight');
  await expect.poll(width).toBeGreaterThan(before + 8);
  const saved = await page.evaluate(() => window.job.docToSnapshot(window.doc));
  const row = saved?.blocks.children
    .find(b => b.flavour === 'affine:note')
    ?.children.find(b => b.flavour === 'affine:columns');
  expect(row?.children).toHaveLength(3);
  expect(row?.children[0].props.weight).toBeGreaterThan(1);
  await page.setViewportSize({ width: 420, height: 800 });
  await expect(bar).toBeHidden();
  await page.setViewportSize({ width: 960, height: 900 });
  await expect.poll(width).toBeGreaterThan(before + 8);
  await switchReadonly(page);
  await expect(columns).toHaveCount(3);
  await expect(page.locator('.affine-column-tools')).toHaveCount(0);
  await expect(bar).toBeHidden();
});

test('fold a heading and reopen its section', async ({ page }) => {
  await choose(page, 'toggleh2', 'Toggle Heading 2');
  await type(page, 'Network');
  await pressEnter(page);
  await type(page, 'Interfaces');
  const body = page.locator('affine-note affine-paragraph').nth(1);
  await expect(body).toContainText('Interfaces');
  const toggle = page.locator('.affine-foldable .toggle-icon').first();
  await toggle.click();
  await expect(body).toBeHidden();
  await toggle.click();
  await expect(body).toBeVisible();
});
