import './page-detail-editor.css';

import { type NoteBlockModel, NoteDisplayMode } from '@blocksuite/affine/model';
import { GfxControllerIdentifier } from '@blocksuite/affine/std/gfx';
import { useLiveData, useService } from '@toeverything/infra';
import clsx from 'clsx';
import { useCallback, useEffect } from 'react';

import type { AffineEditorContainer } from '../blocksuite/block-suite-editor';
import { BlockSuiteEditor } from '../blocksuite/block-suite-editor';
import { DocService } from '../modules/doc';
import { EditorService } from '../modules/editor';
import { EditorSettingService } from '../modules/editor-setting';
import * as styles from './page-detail-editor.css';
import { chartHeight, chartWidth } from './spreadsheet/chart-image';
import type { InsertChartImage } from './spreadsheet/chart-panel';
import { setSheetOpen, sheetLocation, sheetMap } from './spreadsheet/model';
import {
  SpreadsheetIntegrations,
  SpreadsheetPanel,
  useSpreadsheetMode,
} from './spreadsheet/spreadsheet';

declare global {
  // oxlint-disable-next-line no-var
  var currentEditor: AffineEditorContainer | undefined;
}

export type OnLoadEditor = (
  editor: AffineEditorContainer
) => (() => void) | void;

export interface PageDetailEditorProps {
  onLoad?: OnLoadEditor;
  readonly?: boolean;
  spreadsheetReadonly?: boolean;
}

type DocMetaWithHeaderImage = {
  headerImage?: string;
};

export const PageDetailEditor = ({
  onLoad,
  readonly,
  spreadsheetReadonly = readonly,
}: PageDetailEditorProps) => {
  const editor = useService(EditorService).editor;
  const mode = useLiveData(editor.mode$);
  const defaultOpenProperty = useLiveData(editor.defaultOpenProperty$);

  const doc = useService(DocService).doc;
  const docMeta = useLiveData(doc.meta$) as DocMetaWithHeaderImage | null;
  const pageWidth = useLiveData(doc.properties$.selector(p => p.pageWidth));

  const isSharedMode = editor.isSharedMode;
  const spreadsheetOpen = useSpreadsheetMode(editor);
  const trash = useLiveData(doc.trash$);
  const spreadsheetEnabled = !isSharedMode && !trash;
  const showSpreadsheet = spreadsheetEnabled && spreadsheetOpen;
  const editorSetting = useService(EditorSettingService).editorSetting;
  const settings = useLiveData(
    editorSetting.settings$.selector(s => ({
      fontFamily: s.fontFamily,
      customFontFamily: s.customFontFamily,
      fullWidthLayout: s.fullWidthLayout,
    }))
  );
  const fullWidthLayout = pageWidth
    ? pageWidth === 'fullWidth'
    : settings.fullWidthLayout;

  const insertChartImage = useCallback<InsertChartImage>(
    async (image, caption, target) => {
      const store = doc.blockSuiteDoc;
      if (spreadsheetReadonly || store.readonly)
        throw new Error('Document en lecture seule');

      const root = store.root;
      if (!root) throw new Error('Document indisponible');
      const sourceId = await store.blobSync.set(image);
      if (store.root !== root || store.readonly || doc.trash$.value)
        throw new Error('Document indisponible');

      const props = {
        sourceId,
        caption,
        size: image.size,
        width: chartWidth,
        height: chartHeight,
      };
      if (target === 'page') {
        const note = root.children.find(
          (child): child is NoteBlockModel =>
            child.flavour === 'affine:note' &&
            (child as NoteBlockModel).props.displayMode !==
              NoteDisplayMode.EdgelessOnly
        );
        const parent =
          note?.id ??
          store.addBlock(
            'affine:note',
            { displayMode: NoteDisplayMode.DocOnly },
            root.id
          );
        const block = store.addBlock('affine:image', props, parent);
        editor.setMode(target);
        setSheetOpen(editor, false);
        editor.setSelector({ blockIds: [block] });
        return;
      }
      const surface = store.getBlocksByFlavour('affine:surface')[0];
      if (!surface) throw new Error('Canevas indisponible');
      const gfx =
        editor.mode$.value === 'edgeless'
          ? editor.editorContainer$.value?.host?.std.get(
              GfxControllerIdentifier
            )
          : undefined;
      const center = editor.scrollPosition.edgeless;
      const x = gfx?.viewport.centerX ?? center?.centerX ?? 320;
      const y = gfx?.viewport.centerY ?? center?.centerY ?? 240;
      const block = store.addBlock(
        'affine:image',
        {
          ...props,
          ...(gfx ? { index: gfx.layer.generateIndex() } : {}),
          xywh: JSON.stringify([
            x - chartWidth / 2,
            y - chartHeight / 2,
            chartWidth,
            chartHeight,
          ]),
        },
        surface.model.id
      );
      editor.setMode(target);
      setSheetOpen(editor, false);
      editor.setSelector({ elementIds: [block] });
    },
    [doc, editor, spreadsheetReadonly]
  );

  useEffect(() => {
    editor.doc.blockSuiteDoc.readonly = readonly ?? false;
  }, [editor, readonly]);

  return (
    <>
      {showSpreadsheet && (
        <SpreadsheetPanel
          map={sheetMap(editor)}
          readonly={spreadsheetReadonly ?? false}
          initialCell={sheetLocation(editor)}
          insertChartImage={insertChartImage}
        />
      )}
      {!showSpreadsheet && docMeta?.headerImage && (
        <img
          src={docMeta.headerImage}
          alt="Document header"
          style={{
            width: '100%',
            maxHeight: 240,
            objectFit: 'cover',
            borderRadius: 8,
            marginBottom: 12,
          }}
        />
      )}

      {spreadsheetEnabled && !showSpreadsheet && (
        <SpreadsheetIntegrations
          editor={editor}
          mode={mode}
          readonly={
            (mode === 'edgeless' ? spreadsheetReadonly : readonly) ?? false
          }
        />
      )}
      <BlockSuiteEditor
        className={clsx(styles.editor, {
          'full-screen': !isSharedMode && fullWidthLayout,
          'is-public': isSharedMode,
          'affine-prototype-hide-editor': showSpreadsheet,
        })}
        mode={mode}
        defaultOpenProperty={defaultOpenProperty}
        page={editor.doc.blockSuiteDoc}
        shared={isSharedMode}
        readonly={readonly}
        onEditorReady={onLoad}
      />
    </>
  );
};
