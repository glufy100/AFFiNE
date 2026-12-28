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

test('database scalar authority transfers and recovers from the source without copying values', async ({
  page,
}) => {
  await page.goto('/');
  await waitForEditorLoad(page);
  const root = page.locator('affine-page-root');
  const linked = root.locator('affine-linked-data');
  const cost = linked
    .getByRole('spinbutton', { name: 'Cost', exact: true })
    .first();
  const lock = linked
    .getByRole('checkbox', { name: 'Source of truth · Cost', exact: true })
    .first();
  const native = root.locator('affine-database').first();
  const nativeCost = native.locator('affine-database-number-cell').first();
  await expect(cost).toHaveValue('12');
  await expect(lock).not.toBeChecked();
  await lock.check();
  await expect(lock).toBeChecked();
  await nativeCost.dblclick();
  await expect(nativeCost.locator('input')).toHaveCount(0);
  await cost.fill('23.75');
  await cost.press('Tab');
  await expect(root.locator('.dash-grid output')).toHaveText(['2', '31.75']);
  await page.reload();
  await waitForEditorLoad(page);
  await expect(lock).toBeChecked();
  await expect(cost).toHaveValue('23.75');
  await native.hover();
  await native.getByTestId('database-ops').click();
  await page.getByText('Source of truth', { exact: true }).last().click();
  const dialog = page.getByRole('dialog', { name: 'Source of truth' });
  await expect(dialog).toBeVisible();
  await dialog
    .getByRole('combobox', { name: 'Property', exact: true })
    .selectOption({ label: 'Cost' });
  const owner = dialog.getByRole('combobox', {
    name: 'Source of truth',
    exact: true,
  });
  const firstView = await owner.locator('option').nth(1).getAttribute('value');
  expect(firstView).toBeTruthy();
  await owner.selectOption(firstView ?? '');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(cost).not.toBeEditable();
  await expect(lock).not.toBeChecked();
  await nativeCost.dblclick();
  await expect(nativeCost.locator('input')).toBeVisible();
  await nativeCost.locator('input').fill('24');
  await nativeCost.locator('input').press('Enter');
  await expect(cost).toHaveValue('24');
  await expect(root.locator('.dash-grid output')).toHaveText(['2', '32']);
  // The destination can explicitly take authority again, never silently.
  await lock.check();
  await expect(cost).toBeEditable();
  await lock.uncheck();
  await expect(lock).not.toBeChecked();
  await expect(cost).toBeEditable();
  await expect(cost).toHaveValue('24');
  await lock.check();
  await page.getByTestId('header-dropDownButton').click();
  await page.getByTestId('editor-option-menu-delete').click();
  const confirm = page.getByRole('dialog', { name: 'Delete doc?' });
  await confirm.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(
    page.getByText(
      'Release database source-of-truth fields before deleting this page.',
      { exact: true }
    )
  ).toBeVisible();
  await expect(confirm).not.toBeVisible();
  await expect(cost).toHaveValue('24');
  // Removing the selected alias must not erase the canonical value or make
  // the source unrecoverable.
  const ownerPanel = linked
    .filter({
      has: page.getByRole('spinbutton', { name: 'Cost', exact: true }),
    })
    .first();
  await ownerPanel.getByRole('button', { name: 'Remove link' }).click();
  await page.reload();
  await waitForEditorLoad(page);
  await native.hover();
  await native.getByTestId('database-ops').click();
  await page.getByText('Source of truth', { exact: true }).last().click();
  await expect(dialog).toBeVisible();
  await dialog
    .getByRole('combobox', { name: 'Property', exact: true })
    .selectOption({ label: 'Cost' });
  await dialog
    .getByRole('combobox', { name: 'Source of truth', exact: true })
    .selectOption('');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(root.locator('.dash-grid output')).toHaveText(['2', '32']);
});

test('todo checked authority transfers between native and linked placement and recovers after alias removal', async ({
  page,
}) => {
  await page.goto('/');
  await newNote(page, 'Task authority');
  await page.keyboard.type('[] ', { delay: 40 });
  await page.keyboard.insertText('Check network');
  const native = page.locator('affine-list').first();
  const nativeCheck = native.locator('.affine-list-block__todo-prefix');
  await expect(native).toContainText('Check network');
  await page.keyboard.press('Enter');
  // Empty todo → regular paragraph before inserting the synced block.
  await page.keyboard.press('Enter');
  await page.keyboard.type('/sync', { delay: 50 });
  await page.getByTestId('Synced block').click();
  const panel = page.locator('affine-linked-data').last();
  await panel.getByRole('button', { name: /This page/ }).click();
  await panel.getByRole('button', { name: 'Check network' }).click();
  const aliasCheck = panel.getByRole('checkbox');
  const nativeLock = native.getByRole('button', {
    name: 'Source of truth',
    exact: true,
  });
  await nativeLock.click();
  await expect(aliasCheck).toBeDisabled();
  await panel
    .getByRole('button', { name: 'Source of truth', exact: true })
    .click();
  await expect(aliasCheck).toBeEnabled();
  await expect(nativeCheck).toHaveAttribute('aria-disabled', 'true');
  await aliasCheck.check();
  await expect(aliasCheck).toBeChecked();
  await expect(native.locator('.affine-list--checked')).toBeVisible();
  await page.reload();
  await waitForEditorLoad(page);
  await expect(nativeCheck).toHaveAttribute('aria-disabled', 'true');
  await expect(aliasCheck).toBeChecked();
  await panel.getByRole('button', { name: 'Remove link' }).click();
  await expect(panel).toHaveCount(0);
  await expect(nativeCheck).toHaveAttribute('aria-disabled', 'true');
  await native.getByRole('button', { name: 'Release source of truth' }).click();
  await expect(nativeCheck).toHaveAttribute('aria-disabled', 'false');
  await nativeCheck.click();
  await expect(native.locator('.affine-list--checked')).toHaveCount(0);
});

test('original-only text authority keeps native text editable and releases from native source', async ({
  page,
}) => {
  await page.goto('/');
  await newNote(page, 'Native text authority');
  await page.keyboard.insertText('Original message');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/sync', { delay: 50 });
  await page.getByTestId('Synced block').click();
  const panel = page.locator('affine-linked-data').last();
  await panel.getByRole('button', { name: /This page/ }).click();
  await panel.getByRole('button', { name: 'Original message' }).click();
  const alias = panel.getByRole('textbox', { name: 'Text', exact: true });
  await panel
    .getByRole('button', {
      name: 'Original is the only editable source · Text',
    })
    .click();
  await expect(alias).not.toBeEditable();
  const native = page.locator('affine-paragraph').first();
  await native.locator('rich-text .inline-editor').click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' edited');
  await expect(alias).toHaveValue('Original message edited');
  await page.reload();
  await waitForEditorLoad(page);
  await expect(alias).not.toBeEditable();
  await native.getByRole('button', { name: 'Restore shared editing' }).click();
  await expect(alias).toBeEditable();
  await alias.fill('Shared again');
  await expect(native).toContainText('Shared again');
});

test('original-only simple table authority protects one cell and recovers from native cell', async ({
  page,
}) => {
  await page.goto('/');
  const original = await newNote(page, 'Native table authority');
  await createTable(page);
  const destination = await newNote(page, 'Native table projection');
  const panel = await link(
    page,
    'sync',
    'Synced block',
    'Native table authority',
    'Simple table'
  );
  const locked = panel.getByRole('textbox', { name: 'Cell 2, 2' });
  const other = panel.getByRole('textbox', { name: 'Cell 2, 1' });
  await panel
    .getByRole('button', {
      name: 'Original is the only editable source · Cell 2, 2',
    })
    .click();
  await expect(locked).not.toBeEditable();
  await expect(other).toBeEditable();
  await page.goto(original);
  await waitForEditorLoad(page);
  const native = page.locator('affine-table-cell').last();
  const field = native.locator('rich-text .inline-editor');
  await field.click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' native');
  await expect(native).toContainText('Cell4 native');
  await native.getByRole('button', { name: 'Restore shared editing' }).click();
  await page.goto(destination);
  await waitForEditorLoad(page);
  await expect(locked).toHaveValue('Cell4 native');
  await expect(locked).toBeEditable();
});

test('plain paragraph delegates source of truth to one linked placement and recovers natively', async ({
  page,
}) => {
  await page.goto('/');
  const original = await newNote(page, 'Delegated paragraph');
  await page.keyboard.insertText('Canonical paragraph');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('Protected neighbor');
  const destination = await newNote(page, 'Delegated projection');
  const panel = await link(
    page,
    'sync',
    'Synced block',
    'Delegated paragraph',
    'Canonical paragraph'
  );
  const body = panel.getByRole('textbox', { name: 'Text', exact: true });
  await panel
    .getByRole('button', { name: 'Source of truth', exact: true })
    .click();
  await expect(body).toBeEditable();
  await body.fill('Owner edit');
  const otherPage = await newNote(page, 'Delegated second projection');
  const other = await link(
    page,
    'sync',
    'Synced block',
    'Delegated paragraph',
    'Owner edit'
  );
  const otherBody = other.getByRole('textbox', { name: 'Text', exact: true });
  await expect(otherBody).not.toBeEditable();
  await expect(otherBody).toHaveValue('Owner edit');
  await page.goto(original);
  await waitForEditorLoad(page);
  const native = page.locator('affine-page-root affine-paragraph').first();
  const input = native.locator('rich-text .inline-editor');
  await expect(input).toHaveAttribute('contenteditable', 'false');
  await expect(native).toContainText('Owner edit');
  await input.click();
  await page.keyboard.insertText('Denied native');
  await expect(native).not.toContainText('Denied native');
  // Backspace from a normal neighboring paragraph cannot merge into the
  // protected surviving text or delete the neighbor.
  const neighbor = page.locator('affine-page-root affine-paragraph').nth(1);
  const neighborInput = neighbor.locator('rich-text .inline-editor');
  await neighborInput.click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Backspace');
  await expect(native).toContainText('Owner edit');
  await expect(neighbor).toContainText('Protected neighbor');
  await page.reload();
  await waitForEditorLoad(page);
  await expect(input).toHaveAttribute('contenteditable', 'false');
  await native.getByRole('button', { name: 'Restore shared editing' }).click();
  await expect(input).toBeEditable();
  await page.goto(otherPage);
  await waitForEditorLoad(page);
  await expect(otherBody).toBeEditable();
  await page.goto(destination);
  await waitForEditorLoad(page);
  await expect(body).toBeEditable();
  await expect(body).toHaveValue('Owner edit');
});
