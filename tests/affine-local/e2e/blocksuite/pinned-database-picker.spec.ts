import { test } from '@affine-test/kit/playwright';
import {
  clickNewPageButton,
  waitForEditorLoad,
} from '@affine-test/kit/utils/page-logic';
import { expect } from '@playwright/test';

test('native sheet picker previews a real pinned database and refuses overwriting cells', async ({
  page,
}) => {
  await page.goto('/');
  await waitForEditorLoad(page);
  await expect(page.locator('affine-database').first()).toBeVisible();
  const source = await page
    .locator('affine-database')
    .first()
    .evaluate(el => {
      const native = el as unknown as {
        store: { id: string };
        model: {
          id: string;
          children: { id: string }[];
          props: { columns: { id: string; name: string }[] };
        };
      };
      return {
        sourceDocId: native.store.id,
        databaseId: native.model.id,
        rowIds: [native.model.children[1].id, native.model.children[0].id],
        columns: ['Cost', 'Booked'].map(
          name =>
            native.model.props.columns.find(column => column.name === name)?.id
        ),
      };
    });
  await clickNewPageButton(page, 'Pinned relation picker');
  await waitForEditorLoad(page);
  await page.getByTestId('switch-spreadsheet-mode-button').click();
  const sheet = page.getByRole('region', { name: 'Document spreadsheet' });
  const cell = (id: string) => sheet.locator(`[data-address="${id}"]`);
  await cell('A1').click();
  const formula = sheet.getByLabel('Value or formula');
  await formula.fill('Keep me');
  await formula.press('Enter');
  await expect(cell('A1')).toHaveText('Keep me');
  await page
    .getByRole('button', { name: 'Link a database', exact: true })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Link a database' });
  await expect(dialog).toBeVisible();
  await dialog
    .getByRole('combobox', { name: 'Choose a page' })
    .selectOption({ label: 'Welcome to AFFiNE' });
  await dialog
    .getByRole('combobox', { name: 'Choose a native database' })
    .selectOption({ label: 'Event budget' });
  await dialog.getByRole('checkbox', { name: 'Music', exact: true }).click();
  await dialog.getByRole('checkbox', { name: 'Snacks', exact: true }).click();
  await dialog.getByRole('checkbox', { name: 'Cost', exact: true }).click();
  await dialog.getByRole('checkbox', { name: 'Booked', exact: true }).click();
  const target = dialog.getByLabel('Target range or starting cell');
  await target.fill('A1');
  await dialog.getByRole('button', { name: 'Preview relation' }).click();
  await expect(dialog).toContainText('Choose an empty range');
  await expect(
    dialog.getByRole('button', { name: 'Create relation' })
  ).toBeDisabled();
  await target.fill('B2');
  await dialog.getByRole('button', { name: 'Preview relation' }).click();
  await expect(dialog.getByRole('table')).toContainText('Cost');
  await expect(dialog.getByRole('table').locator('tr').nth(1)).toContainText(
    '8'
  );
  await expect(dialog.getByRole('table').locator('tr').nth(2)).toContainText(
    '12'
  );
  await expect(dialog).toContainText('B2:C4');
  await dialog.getByRole('button', { name: 'Create relation' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(cell('A1')).toHaveText('Keep me');
  await expect(cell('B2')).toHaveText('Cost');
  await expect(cell('B3')).toHaveText('8');
  await expect(cell('B4')).toHaveText('12');
  const destination = await page.locator('affine-page-root').evaluate(el => {
    const { store } = el as unknown as {
      store: { spaceDoc: { getMap(name: string): Map<string, string> } };
    };
    const map = store.spaceDoc.getMap('affine:spreadsheet');
    return {
      link: JSON.parse(map.get('link:B2:C4') ?? 'null'),
      copied: ['B2', 'C2', 'B3', 'C3', 'B4', 'C4'].some(id => map.has(id)),
    };
  });
  expect(destination.link).toEqual({ ...source, range: 'B2:C4', header: true });
  expect(destination.copied).toBe(false);
  await page.reload();
  await waitForEditorLoad(page);
  if (!(await sheet.isVisible()))
    await page.getByTestId('switch-spreadsheet-mode-button').click();
  await expect(cell('B3')).toHaveText('8');
  await expect(cell('B4')).toHaveText('12');
});
