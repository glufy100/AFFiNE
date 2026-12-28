import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  getImageFilesFromLocal,
  registerNativeImageFilesPicker,
} from '../../utils';

describe('getImageFilesFromLocal', () => {
  beforeEach(() => {
    vi.stubGlobal('showOpenFilePicker', undefined);
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(
      function (this: HTMLInputElement) {
        this.dispatchEvent(new Event('cancel'));
      }
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    registerNativeImageFilesPicker(null);
    vi.restoreAllMocks();
  });

  it('prefers the registered native image picker when available', async () => {
    const file = new File(['picked-image'], 'picked.png', {
      type: 'image/png',
      lastModified: 123,
    });
    const nativePicker = vi.fn(async () => [file]);
    registerNativeImageFilesPicker(nativePicker);

    const files = await getImageFilesFromLocal();

    expect(nativePicker).toHaveBeenCalledTimes(1);
    expect(files).toEqual([file]);
  });

  it('falls back to the standard picker when the native picker rejects', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const nativePicker = vi.fn(async () => {
      throw new Error('Native picker failed');
    });
    registerNativeImageFilesPicker(nativePicker);

    const files = await getImageFilesFromLocal();

    expect(nativePicker).toHaveBeenCalledTimes(1);
    expect(files).toEqual([]);
    expect(HTMLInputElement.prototype.click).toHaveBeenCalledTimes(1);
    expect(document.querySelector('.affine-upload-input')).toBeNull();
  });
});
