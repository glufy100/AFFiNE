import { expect } from '@playwright/test';

import { edgelessCommonSetup } from './utils/actions/edgeless.js';
import { test } from './utils/playwright.js';

test('playground debug icons and canvas fonts are available without CDNs', async ({
  page,
}) => {
  const cdnRequests: string[] = [];
  await page.route(
    /https:\/\/(?:cdn\.jsdelivr\.net|fonts\.cdnfonts\.com|fonts\.googleapis\.com|cdn\.affine\.pro)\//,
    async route => {
      cdnRequests.push(route.request().url());
      await route.abort();
    }
  );

  await edgelessCommonSetup(page);
  const icons = page.locator('sl-icon[library="playground"]');
  await expect(icons).toHaveCount(6);
  await expect
    .poll(() =>
      icons.evaluateAll(elements =>
        elements.every(element => !!element.shadowRoot?.querySelector('svg'))
      )
    )
    .toBe(true);
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const fonts = await document.fonts.load('400 16px Inter');
        return fonts.some(font => font.status === 'loaded');
      })
    )
    .toBe(true);
  expect(cdnRequests).toEqual([]);
});
