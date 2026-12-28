import { test } from '@affine-test/kit/playwright';
import { clickNewPageButton } from '@affine-test/kit/utils/page-logic';
import { expect } from '@playwright/test';

for (const locale of ['en', 'fr'] as const) {
  test(`diagram controls use the selected ${locale} locale`, async ({
    page,
  }) => {
    const french = locale === 'fr';
    await page.addInitScript(language => {
      localStorage.setItem('global-cache:i18n_lng', JSON.stringify(language));
    }, locale);
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('lang', locale);
    await clickNewPageButton(page, 'Diagram localization');
    await page.getByTestId('switch-edgeless-mode-button').click();
    const canvas = page.locator('affine-edgeless-root');
    await expect(canvas).toBeVisible();
    await page
      .locator('.edgeless-shape-button')
      .first()
      .click({ position: { x: 2, y: 2 } });
    const library = page
      .locator('edgeless-shape-menu')
      .getByLabel(
        french ? 'Bibliothèque de formes de diagramme' : 'Diagram shape library'
      );
    await expect(library).toBeVisible();
    await expect(library.locator('optgroup').first()).toHaveAttribute(
      'label',
      french ? 'Réseau' : 'Network'
    );
    await expect(library.locator('option[value="router"]')).toContainText(
      french ? 'Routeur' : 'Router'
    );
    await library.selectOption('router');
    const bounds = await canvas.boundingBox();
    if (!bounds) throw new Error('Canvas unavailable');
    await page.mouse.click(
      bounds.x + bounds.width * 0.65,
      bounds.y + bounds.height * 0.3
    );

    const pen = page.locator('.edgeless-pen-button').first();
    await pen.click();
    const selector = page
      .locator('edgeless-pen-menu')
      .getByLabel(french ? 'Type de stylo' : 'Pen type');
    if (!(await selector.isVisible()))
      await page.locator('.edgeless-brush-button').first().click();
    await expect(selector).toBeVisible();
    await expect(selector.locator('option[value="marker"]')).toHaveText(
      french ? 'Marqueur' : 'Marker'
    );
    await selector.selectOption('marker');
    await expect(selector).toHaveValue('marker');

    // Draw an orthogonal connector using the real canvas toolbar. Its new
    // route controls must be discoverable by accessible name in either language.
    await page.locator('.edgeless-connector-button').first().click();
    await page
      .locator(
        'edgeless-connector-menu .connector-mode-button-group edgeless-tool-icon-button'
      )
      .nth(1)
      .click();
    await page.mouse.move(
      bounds.x + bounds.width * 0.18,
      bounds.y + bounds.height * 0.45
    );
    await page.mouse.down();
    await page.mouse.move(
      bounds.x + bounds.width * 0.45,
      bounds.y + bounds.height * 0.62,
      { steps: 10 }
    );
    await page.mouse.up();
    const radius = page.getByLabel(
      french ? 'Rayon des angles' : 'Corner radius'
    );
    await expect(radius).toBeVisible();
    await radius.fill('16');
    await radius.press('Tab');
    await expect(radius).toHaveValue('16');
    const dotted = page.getByRole('button', {
      name: french ? 'Ligne pointillée' : 'Dotted line',
    });
    await expect(dotted).toHaveAttribute('aria-pressed', 'false');
    await dotted.press('Enter');
    await expect(dotted).toHaveAttribute('aria-pressed', 'true');
    const bridges = page.getByRole('button', {
      name: french ? 'Ponts aux croisements' : 'Bridge crossings',
    });
    await expect(bridges).toHaveAttribute('aria-pressed', 'false');
    await bridges.press('Space');
    await expect(bridges).toHaveAttribute('aria-pressed', 'true');
  });
}
