import { test } from '@affine-test/kit/playwright';
import {
  addDatabase,
  clickNewPageButton,
  waitForEditorLoad,
} from '@affine-test/kit/utils/page-logic';
import { expect, type Page } from '@playwright/test';

import { addColumn } from './database/utils';

async function insertButton(page: Page) {
  await page.goto('/');
  await clickNewPageButton(page, 'Workshop');
  await page.locator('doc-title .inline-editor').first().press('Enter');
  await expect(
    page.locator('affine-page-root affine-paragraph').first()
  ).toBeVisible();
  await page.keyboard.type('/button', { delay: 45 });
  await page.getByTestId('Button').click();
  const panel = page.locator('affine-page-root affine-action-button');
  await expect(panel.getByLabel('Button name')).toBeVisible();
  return panel;
}

test('reopen a saved button, cancel its preview and then create a page and a task', async ({
  page,
}) => {
  const panel = await insertButton(page);
  await panel
    .getByRole('button', { name: 'Meeting notes', exact: true })
    .click();
  await panel.getByLabel('Button name').fill('Start review');
  await panel.getByLabel('Page title').fill('Review for {{page}}');
  await panel.getByRole('button', { name: /Insert text below/ }).click();
  await panel
    .getByLabel('Template content')
    .last()
    .fill('- [ ] Check {{page}}');
  await panel.getByRole('button', { name: 'Save button' }).click();
  const run = panel.getByRole('button', { name: 'Start review' });
  await expect(run).toBeVisible();
  await page.reload();
  await waitForEditorLoad(page);
  await run.click();
  await expect(panel.locator('ol')).toContainText('Review for Workshop');
  await panel.getByRole('button', { name: 'Cancel' }).click();
  const task = page
    .locator('affine-list')
    .filter({ hasText: 'Check Workshop' });
  await expect(task).toHaveCount(0);
  await run.click();
  await panel.getByRole('button', { name: 'Run actions' }).click();
  await expect(panel.getByRole('status')).toContainText('Actions completed');
  await expect(task).toHaveCount(1);
  await panel.getByRole('button', { name: /Review for Workshop/ }).click();
  await expect(
    page.locator('affine-paragraph').filter({ hasText: 'Decisions' })
  ).toBeVisible();
  await expect(
    page.locator('affine-list').filter({ hasText: 'Follow up' })
  ).toBeVisible();
});

test('target the row created by this run and require a valid checkbox before saving', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1080 });
  const panel = await insertButton(page);
  await panel.getByRole('button', { name: 'Cancel' }).click();
  await page
    .locator('affine-page-root affine-paragraph rich-text')
    .last()
    .click();
  await addDatabase(page, 'Inventory');
  await addColumn(page, 'Checkbox');
  await page.keyboard.press('Escape');
  await panel.getByRole('button', { name: 'Edit button' }).click();
  await panel.getByLabel('Button name').fill('Log delivery');
  await panel.getByRole('button', { name: /Add database row/ }).click();
  await panel.getByLabel('Row title').fill('Parcel');
  await panel.getByRole('button', { name: /Update status/ }).click();
  await panel.getByRole('button', { name: 'Save button' }).click();
  await expect(panel.getByRole('alert')).toBeVisible();
  await panel
    .getByLabel('Row', { exact: true })
    .selectOption({ label: 'Last row added by this button' });
  await panel.getByLabel('Status or checkbox').selectOption({ index: 1 });
  await panel.getByLabel('New value').selectOption({ label: 'Checked' });
  await panel.getByRole('button', { name: 'Save button' }).click();
  await panel.getByRole('button', { name: 'Log delivery' }).click();
  await expect(panel.locator('ol')).toContainText('Parcel');
  await panel.getByRole('button', { name: 'Run actions' }).click();
  await expect(panel.getByRole('status')).toContainText('Actions completed');
  await expect(page.locator('affine-database')).toContainText('Parcel');
  await page.locator('affine-database').hover();
  await page.getByTestId('database-ops').click();
  await page.getByText('Add linked list view', { exact: true }).click();
  const list = page.locator('affine-linked-data');
  await list.getByRole('button', { name: 'Table', exact: true }).click();
  const updated = list.getByRole('row', { name: /Parcel/ });
  const statusCell = updated.getByRole('checkbox', {
    name: 'Column',
    exact: true,
  });
  const sourceOfTruth = updated.getByRole('checkbox', {
    name: 'Source of truth · Column',
    exact: true,
  });
  await expect(statusCell).toBeChecked();
  await expect(sourceOfTruth).not.toBeChecked();
  await expect(
    list.locator('tbody tr').first().getByRole('checkbox', {
      name: 'Column',
      exact: true,
    })
  ).not.toBeChecked();

  // A concurrent edit between preview and confirmation must win.
  await panel.getByRole('button', { name: 'Edit button' }).click();
  await panel.getByRole('button', { name: 'Remove action' }).first().click();
  await panel
    .getByLabel('Row', { exact: true })
    .selectOption({ label: 'Parcel' });
  await panel.getByRole('button', { name: 'Save button' }).click();
  await panel.getByRole('button', { name: 'Log delivery' }).click();
  await expect(panel.locator('ol')).toContainText('Parcel');
  await statusCell.uncheck();
  await panel.getByRole('button', { name: 'Run actions' }).click();
  await expect(panel.getByRole('alert')).toContainText('changed');
  await expect(statusCell).not.toBeChecked();
  await panel.getByRole('button', { name: 'Log delivery' }).click();
  await panel.getByRole('button', { name: 'Run actions' }).click();
  await expect(statusCell).toBeChecked();
  await expect(sourceOfTruth).not.toBeChecked();
  await page.reload();
  await waitForEditorLoad(page);
  await expect(statusCell).toBeChecked();
  await expect(sourceOfTruth).not.toBeChecked();
  await expect(page.locator('affine-database')).toContainText('Parcel');
});

test('block incomplete sequences and keep the chosen order on the canvas', async ({
  page,
}) => {
  const panel = await insertButton(page);
  await panel.getByRole('button', { name: 'New task', exact: true }).click();
  await panel.getByLabel('Template content').fill('Review notes');
  await panel.getByRole('button', { name: /Add database row/ }).click();
  await expect(panel).toContainText('Add a database on this page first');
  await panel.getByRole('button', { name: 'Save button' }).click();
  await expect(panel.getByRole('alert')).toBeVisible();
  await panel.getByRole('button', { name: 'Remove action' }).last().click();
  await panel.getByRole('button', { name: /Insert text below/ }).click();
  await panel.getByLabel('Template content').last().fill('## Agenda');
  await panel.getByRole('button', { name: 'Move earlier' }).last().click();
  await panel.getByRole('button', { name: 'Save button' }).click();
  await panel.getByRole('button', { name: 'New task', exact: true }).click();
  await expect(panel.locator('li').first()).toContainText('Agenda');
  await panel.getByRole('button', { name: 'Run actions' }).click();
  await expect(panel.getByRole('status')).toContainText('Actions completed');
  await page.getByTestId('switch-edgeless-mode-button').click();
  const note = page
    .locator('affine-edgeless-note')
    .filter({ has: page.locator('affine-action-button') });
  await expect(
    note.getByRole('button', { name: 'New task', exact: true })
  ).toBeVisible();
  await expect(
    note.locator('affine-paragraph').filter({ hasText: /Agenda|Review notes/ })
  ).toHaveText([/Agenda/, /Review notes/]);
});
