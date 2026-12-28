import { test } from '@affine-test/kit/playwright';
import {
  clickNewPageButton,
  waitForEditorLoad,
} from '@affine-test/kit/utils/page-logic';
import { expect } from '@playwright/test';

test('Gantt reads live sheet data, edits the canonical cell and survives a mode switch', async ({
  page,
}) => {
  await page.goto('/');
  await clickNewPageButton(page, 'Project schedule');
  const sheetButton = page.getByTestId('switch-spreadsheet-mode-button');
  const noteButton = page.getByTestId('switch-page-mode-button');
  const sheet = page.getByRole('region', { name: 'Document spreadsheet' });
  const write = async (address: string, value: string) => {
    await sheet.locator(`[data-address="${address}"]`).click();
    const input = sheet.getByLabel('Value or formula');
    await input.fill(value);
    await input.press('Enter');
  };
  await sheetButton.click();
  for (const [cell, value] of [
    ['A1', 'ID'],
    ['B1', 'Task'],
    ['C1', 'Start'],
    ['D1', 'Duration'],
    ['E1', 'Dependencies'],
    ['F1', 'Progress'],
    ['A2', 'A'],
    ['B2', 'Prepare'],
    ['C2', '2027-01-01'],
    ['D2', '3'],
    ['F2', '50%'],
    ['A3', 'B'],
    ['B3', 'Deploy'],
    ['D3', '2'],
    ['E3', 'A'],
    ['F3', '0'],
  ])
    await write(cell, value);
  await noteButton.click();
  await page.locator('affine-paragraph rich-text').first().click();
  await page.keyboard.type('/gantt', { delay: 40 });
  await page.getByTestId('Gantt').click();
  const panel = page.locator('affine-linked-data');
  await panel.getByRole('button', { name: /This page/ }).click();
  await panel.getByRole('button', { name: 'Document spreadsheet' }).click();
  await expect(panel.locator('.gt-row')).toHaveCount(2);
  await expect(panel.locator('.gt-heading')).toContainText('2027-01-06');
  const progress = panel.getByRole('spinbutton', {
    name: 'Progress · Prepare',
    exact: true,
  });
  await expect(progress).toHaveValue('50');
  const duration = panel.getByRole('spinbutton', {
    name: 'Duration · Prepare',
    exact: true,
  });
  await duration.fill('5');
  await duration.press('Tab');
  await expect(panel.locator('.gt-heading')).toContainText('2027-01-08');
  await sheetButton.click();
  await expect(sheet.locator('[data-address="D2"]')).toHaveText('5');
  await noteButton.click();
  // Lock the original sheet first, then transfer to the Gantt placement.
  await sheetButton.click();
  await sheet.locator('[data-address="D2"]').click();
  const sheetLock = page.getByRole('button', {
    name: 'Source of truth',
    exact: true,
  });
  await sheetLock.click();
  await expect(sheetLock).toHaveAttribute('aria-pressed', 'true');
  await noteButton.click();
  await expect(duration).not.toBeEditable();
  const authority = panel.getByRole('checkbox', {
    name: 'Source of truth · Duration · Prepare',
  });
  await expect(authority).toBeEnabled();
  await authority.check();
  await expect(authority).toBeChecked();
  await sheetButton.click();
  await sheet.locator('[data-address="D2"]').click();
  await expect(sheet.getByLabel('Value or formula')).toHaveAttribute(
    'readonly',
    ''
  );
  await noteButton.click();
  await expect(authority).toBeChecked();
  await expect(duration).toBeEditable();
  await authority.uncheck();
  await expect(authority).not.toBeChecked();
  await page.getByTestId('switch-edgeless-mode-button').click();
  await expect(
    page.locator('affine-edgeless-note affine-linked-data .gt-row')
  ).toHaveCount(2);
  await noteButton.click();
  await page.reload();
  await waitForEditorLoad(page);
  await expect(panel.locator('.gt-heading')).toContainText('2027-01-08');
  await panel.getByRole('button', { name: 'Calendar', exact: true }).click();
  await expect(panel.locator('.gt-cards')).toContainText('Deploy');
  await panel.getByRole('button', { name: 'Kanban', exact: true }).click();
  await expect(panel.locator('.gt-board')).toContainText('Prepare');
  await expect(panel.locator('.gt-board progress').first()).toHaveJSProperty(
    'value',
    50
  );
  await sheetButton.click();
  await write('F3', 'abc');
  await noteButton.click();
  await expect(
    panel.locator('.gt-board .gt-card').filter({ hasText: 'Deploy' })
  ).toContainText('Invalid dates, duration or progress');
  await expect(
    panel
      .locator('.gt-board .gt-card')
      .filter({ hasText: 'Deploy' })
      .locator('progress')
  ).toHaveCount(0);
  await expect(progress).toHaveValue('50');
});

test('the existing Endless Gantt template inserts a native schedule instead of static shapes', async ({
  page,
}) => {
  await page.goto('/');
  await clickNewPageButton(page, 'Canvas project');
  await page.getByTestId('switch-edgeless-mode-button').click();
  await page.locator('edgeless-template-button').click();
  const gallery = page.locator('edgeless-templates-panel');
  await gallery
    .locator('.category-entry')
    .getByText('Project Management', { exact: true })
    .click();
  const item = gallery
    .locator('.template-item')
    .filter({ hasText: 'Gantt Chart' });
  await expect(item).toHaveCount(1);
  const origin = await item.boundingBox();
  const canvas = await page.locator('affine-edgeless-root').boundingBox();
  if (!origin || !canvas)
    throw new Error('Missing template or canvas geometry');
  await page.mouse.move(
    origin.x + origin.width / 2,
    origin.y + origin.height / 2
  );
  await page.mouse.down();
  await page.mouse.move(canvas.x + canvas.width * 0.65, canvas.y + 60, {
    steps: 15,
  });
  await page.mouse.up();
  const schedule = page.locator('affine-edgeless-note affine-linked-data');
  await expect(schedule).toHaveCount(1);
  await expect(schedule.getByText('Gantt', { exact: true })).toBeVisible();
  await expect(
    schedule.getByRole('button', { name: 'Create task database' })
  ).toBeVisible();
});

test('an independent Gantt creates exactly one native task database, edits tasks and reloads', async ({
  page,
}) => {
  await page.goto('/');
  await clickNewPageButton(page, 'Independent planning');
  await page.locator('doc-title .inline-editor').first().press('Enter');
  await page.locator('affine-paragraph rich-text').first().click();
  await page.keyboard.type('/gantt', { delay: 40 });
  await page.getByTestId('Gantt').click();
  const panel = page.locator('affine-linked-data');
  const create = panel.getByRole('button', { name: 'Create task database' });
  await expect(create).toBeVisible();
  // Two immediate activation events must not create a second database.
  await create.evaluate(button => {
    (button as HTMLButtonElement).click();
    (button as HTMLButtonElement).click();
  });
  await expect(page.locator('affine-database')).toHaveCount(1);
  await expect(create).toHaveCount(0);
  await expect(
    panel.getByRole('button', { name: 'Change source' })
  ).toBeVisible();
  await panel.getByRole('button', { name: '＋ Add row', exact: true }).click();
  const duration = panel.getByRole('spinbutton', {
    name: 'Duration · Tasks',
    exact: true,
  });
  await expect(duration).toHaveValue('1');
  await expect(panel.locator('.gt-row')).toHaveCount(1);
  await expect(
    panel.getByRole('textbox', { name: 'ID · Tasks', exact: true })
  ).not.toHaveValue('');
  await duration.fill('3');
  await duration.blur();
  await expect(panel.locator('.gt-heading')).toContainText('3 days');
  await page.reload();
  await waitForEditorLoad(page);
  await expect(page.locator('affine-database')).toHaveCount(1);
  await expect(panel.locator('.gt-row')).toHaveCount(1);
  await expect(duration).toHaveValue('3');

  const original = page.url();
  await page.getByTestId('header-dropDownButton').click();
  await page.getByTestId('editor-option-menu-duplicate').press('Enter');
  await page.waitForURL(url => url.href !== original);
  await waitForEditorLoad(page);
  await expect(duration).toHaveValue('3');
  await duration.fill('7');
  await duration.blur();
  await expect(panel.locator('.gt-heading')).toContainText('7 days');
  await page.goto(original);
  await waitForEditorLoad(page);
  await expect(duration).toHaveValue('3');
});
