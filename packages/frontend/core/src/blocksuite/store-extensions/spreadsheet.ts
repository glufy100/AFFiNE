import { type DocSnapshot, StoreExtension } from '@blocksuite/affine/store';

import {
  readSpreadsheet,
  restoreSpreadsheet,
  spreadsheetKey,
} from '../../modules/doc/spreadsheet-storage';

export class SpreadsheetStoreExtension extends StoreExtension {
  static override readonly key = spreadsheetKey;

  override exportSnapshot(snapshot: DocSnapshot) {
    const data = readSpreadsheet(this.store.spaceDoc);
    if (data) snapshot.spreadsheet = data;
  }

  override importSnapshot(snapshot: DocSnapshot, replaceExisting: boolean) {
    const doc = this.store.spaceDoc;
    if (!snapshot.spreadsheet && !replaceExisting) return;
    // Keep BlockSuite's transaction origin when restoring a document.
    this.store.transact(() =>
      restoreSpreadsheet(doc, snapshot.spreadsheet, replaceExisting)
    );
  }
}
