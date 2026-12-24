import { createTable } from '@affine-test/kit/bs/table';
import { test } from '@affine-test/kit/playwright';
import {
  addDatabase,
  clickNewPageButton,
  waitForEditorLoad,
} from '@affine-test/kit/utils/page-logic';
import { expect, type Page } from '@playwright/test';

async function openNote(page: Page, title: string) {
  await clickNewPageButton(page, title);
  await page.locator('doc-title .inline-editor').first().press('Enter');
  await expect(
    page.locator('affine-page-root affine-paragraph').first()
  ).toBeVisible();
}

test('dashboard follows a linked database and remembers widgets and filters', async ({
  page,
}) => {
  await page.goto('/');
  await openNote(page, 'Sources');
  await addDatabase(page, 'Inventory');
  await page.locator('affine-database').hover();
  await page.getByTestId('database-ops').click();
  await page.getByText('Add dashboard', { exact: true }).click();
  const panel = page.locator('affine-linked-data');
  await expect(panel.locator('.dash-grid article')).toHaveCount(3);
  await panel.getByRole('button', { name: 'List', exact: true }).click();
  const titles = panel.getByRole('textbox', { name: 'Title', exact: true });
  await titles.first().fill('Debian');
  await panel.getByRole('button', { name: 'Add row' }).click();
  await titles.last().fill('Debian');
  await openNote(page, 'Summary');
  await page.keyboard.type('/dashboard', { delay: 45 });
  await page.getByTestId('Dashboard').click();
  await panel.getByRole('button', { name: 'Sources', exact: true }).click();
  await panel.getByRole('button', { name: /Inventory/ }).click();
  const filter = panel.getByRole('searchbox', { name: 'Filter rows' });
  await filter.fill('Debian');
  const widgets = panel.locator('.dash-grid article');
  await expect(widgets.nth(0).locator('output')).toHaveText('2');
  await expect(widgets.nth(1).locator('output')).toHaveText('1');
  await expect(widgets.last()).toContainText('Debian');
  await widgets.last().locator('summary').first().click();
  const name = widgets.last().getByLabel('Widget title');
  await name.fill('Machines');
  await name.blur();
  await widgets.last().getByLabel('Display').selectOption('ring');
  await widgets.last().getByRole('button', { name: 'Move earlier' }).click();
  await expect(widgets.nth(1).locator('.dash-circle')).toBeVisible();
  await page.reload();
  await waitForEditorLoad(page);
  await expect(widgets.nth(1)).toHaveAttribute('aria-label', 'Machines');
  await expect(filter).toHaveValue('Debian');
  await panel.getByRole('button', { name: 'Add indicator' }).click();
  await expect(widgets).toHaveCount(4);
  await widgets.last().locator('summary').first().click();
  await widgets.last().getByRole('button', { name: 'Remove widget' }).click();
  await expect(widgets).toHaveCount(3);
});

test('dashboard treats the first row of a simple table as headers', async ({
  page,
}) => {
  await page.goto('/');
  await openNote(page, 'Budget');
  await createTable(page);
  await openNote(page, 'Budget review');
  await page.keyboard.type('/dashboard', { delay: 45 });
  await page.getByTestId('Dashboard').click();
  const panel = page.locator('affine-linked-data');
  await panel.getByRole('button', { name: 'Budget', exact: true }).click();
  await panel.getByRole('button', { name: /Simple table/ }).click();
  const widgets = panel.locator('.dash-grid article');
  await expect(widgets.first().locator('output')).toHaveText('1');
  await expect(widgets.last()).toContainText('Cell3');
  await widgets.last().locator('summary').first().click();
  await expect(
    widgets.last().getByLabel('Group by').locator('option')
  ).toHaveText(['Cell1', 'Cell2']);
});
