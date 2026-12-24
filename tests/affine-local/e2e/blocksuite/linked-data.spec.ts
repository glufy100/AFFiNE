import { createTable } from '@affine-test/kit/bs/table';
import { test } from '@affine-test/kit/playwright';
import {
  addDatabase,
  clickNewPageButton,
  waitForEditorLoad,
} from '@affine-test/kit/utils/page-logic';
import { expect, type Page } from '@playwright/test';

async function newNote(page: Page, title: string) {
  await clickNewPageButton(page, title);
  await page.locator('doc-title .inline-editor').first().press('Enter');
  await expect(
    page.locator('affine-page-root affine-paragraph').first()
  ).toBeVisible();
  return page.url();
}

async function link(
  page: Page,
  query: string,
  name: string,
  source: string,
  block: string
) {
  await page.keyboard.type('/' + query, { delay: 50 });
  await page.getByTestId(name).click();
  const panel = page.locator('affine-linked-data').last();
  await panel.getByRole('button', { name: source, exact: true }).click();
  await panel.getByRole('button', { name: block }).click();
  await expect(
    panel.getByRole('button', { name: 'Change source' })
  ).toBeVisible();
  return panel;
}

test('synced text can be edited in either note and removing a link preserves its source', async ({
  page,
}) => {
  await page.goto('/');
  const original = await newNote(page, 'Operations');
  await page.keyboard.insertText('Check the backup');
  await expect(page.locator('affine-paragraph').first()).toContainText(
    'Check the backup'
  );
  const destination = await newNote(page, 'Handbook');
  const panel = await link(
    page,
    'sync',
    'Synced block',
    'Operations',
    'Check the backup'
  );
  const body = panel.getByRole('textbox', { name: 'Text', exact: true });
  await expect(body).toHaveValue('Check the backup');
  await body.fill('Verify the backup');
  await page.reload();
  await waitForEditorLoad(page);
  await expect(body).toHaveValue('Verify the backup');
  await page.goto(original);
  await waitForEditorLoad(page);
  const paragraph = page.locator('affine-page-root affine-paragraph').first();
  await expect(paragraph).toContainText('Verify the backup');
  await paragraph.locator('rich-text').click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' daily');
  await expect(paragraph).toContainText('Verify the backup daily');
  await page.goto(destination);
  await waitForEditorLoad(page);
  await expect(body).toHaveValue('Verify the backup daily');
  await panel.getByRole('button', { name: 'Remove link' }).click();
  await expect(panel).toHaveCount(0);
  await page.goto(original);
  await waitForEditorLoad(page);
  await expect(paragraph).toContainText('Verify the backup daily');
});

test('linked database views keep filters local while row edits reach the source', async ({
  page,
}) => {
  await page.goto('/');
  const original = await newNote(page, 'Inventory');
  await addDatabase(page, 'Machines');
  const destination = await newNote(page, 'Dashboard');
  const panel = await link(
    page,
    'gallery',
    'Gallery view',
    'Inventory',
    'Machines'
  );
  await expect(panel.locator('.ld-gallery')).toBeVisible();
  const titles = panel.getByRole('textbox', { name: 'Title', exact: true });
  await titles.first().fill('Debian');
  await panel.getByRole('button', { name: 'Add row' }).click();
  await titles.last().fill('Alpine');
  await panel.getByRole('button', { name: 'List', exact: true }).click();
  const filter = panel.getByRole('searchbox', { name: 'Filter rows' });
  await filter.fill('Debian');
  await expect(titles).toHaveCount(1);
  await filter.blur();
  await page.reload();
  await waitForEditorLoad(page);
  await expect(panel.locator('.ld-list')).toBeVisible();
  await expect(filter).toHaveValue('Debian');
  await expect(titles).toHaveCount(1);
  await page.goto(original);
  await waitForEditorLoad(page);
  await expect(page.locator('affine-database')).toContainText('Debian');
  await expect(page.locator('affine-database')).toContainText('Alpine');
  await page.goto(destination);
  await waitForEditorLoad(page);
  await panel.getByRole('button', { name: 'Clear filter' }).click();
  await panel.getByRole('button', { name: 'Table', exact: true }).click();
  await expect(panel.locator('table')).toBeVisible();
  await expect(titles.last()).toHaveValue('Alpine');
});

test('sync a table in a column and edit its original cells', async ({
  page,
}) => {
  await page.goto('/');
  const original = await newNote(page, 'Rates');
  await createTable(page);
  await newNote(page, 'Overview');
  await page.keyboard.type('/2col', { delay: 50 });
  await page.getByTestId('2 Columns').click();
  const column = page.locator('affine-column').last();
  await column.locator('rich-text').first().click();
  const panel = await link(
    page,
    'sync',
    'Synced block',
    'Rates',
    'Simple table'
  );
  const cell = column.getByRole('textbox', { name: 'Cell 2, 2' });
  await expect(cell).toHaveValue('Cell4');
  await cell.fill('New rate');
  await panel.getByRole('button', { name: 'Change source' }).click();
  await panel.getByRole('button', { name: 'Cancel' }).click();
  await expect(cell).toHaveValue('New rate');
  await page.goto(original);
  await waitForEditorLoad(page);
  await expect(page.locator('affine-table-cell').last()).toContainText(
    'New rate'
  );
});

test('a same-page synced block updates the original while typing', async ({
  page,
}) => {
  await page.goto('/');
  await newNote(page, 'Mirrored text');
  await page.keyboard.insertText('Checklist');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/sync', { delay: 50 });
  await page.getByTestId('Synced block').click();
  const panel = page.locator('affine-linked-data');
  await panel.getByRole('button', { name: /This page/ }).click();
  await panel.getByRole('button', { name: 'Checklist' }).click();
  const body = panel.getByRole('textbox', { name: 'Text', exact: true });
  await body.press('End');
  await body.pressSequentially(' updated', { delay: 25 });
  await expect(page.locator('affine-paragraph').first()).toContainText(
    'Checklist updated'
  );
  await expect(body).toHaveValue('Checklist updated');
});

test('the native database menu adds an independent view that follows the original on the canvas', async ({
  page,
}) => {
  await page.goto('/');
  await newNote(page, 'Project');
  await addDatabase(page, 'Roadmap');
  await page.locator('affine-database').hover();
  await page.getByTestId('database-ops').click();
  await page.getByText('Add linked list view', { exact: true }).click();
  const panel = page.locator('affine-linked-data');
  const first = panel
    .getByRole('textbox', { name: 'Title', exact: true })
    .first();
  await expect(panel.locator('.ld-list')).toBeVisible();
  await first.fill('Prototype');
  await expect(page.locator('affine-database')).toContainText('Prototype');
  await page.getByTestId('switch-edgeless-mode-button').click();
  await expect(
    page.locator('affine-edgeless-note affine-linked-data')
  ).toBeVisible();
  await expect(first).toHaveValue('Prototype');
});

test('sorting a linked table never changes the identity of an edited row', async ({
  page,
}) => {
  await page.goto('/');
  const original = await newNote(page, 'Production');
  await addDatabase(page, 'Stations');
  await newNote(page, 'Sorted');
  const panel = await link(
    page,
    'linkeddb',
    'Linked database',
    'Production',
    'Stations'
  );
  const titles = panel.getByRole('textbox', { name: 'Title', exact: true });
  await titles.first().fill('Station 12');
  await panel.getByRole('button', { name: 'Add row' }).click();
  await titles.last().fill('Station 2');
  await panel.getByRole('combobox', { name: 'Sort' }).selectOption('desc');
  await expect(titles.first()).toHaveValue('Station 12');
  await titles.nth(1).fill('Station 8');
  await panel.getByRole('combobox', { name: 'Sort' }).selectOption('original');
  await expect(titles.last()).toHaveValue('Station 8');
  await page.goto(original);
  await waitForEditorLoad(page);
  await expect(page.locator('affine-database')).toContainText('Station 8');
});
