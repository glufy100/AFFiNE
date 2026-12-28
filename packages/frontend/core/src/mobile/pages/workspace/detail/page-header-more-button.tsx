import { IconButton, toast, useConfirmModal } from '@affine/component';
import {
  MenuSeparator,
  MenuSub,
  MobileMenu,
  MobileMenuItem,
} from '@affine/component/ui/menu';
import { useFavorite } from '@affine/core/blocksuite/block-suite-header/favorite';
import { placeEditorChart } from '@affine/core/blocksuite/chart/placement';
import { useOpenChartExample } from '@affine/core/blocksuite/chart/use-chart-example';
import { Guard, useGuard } from '@affine/core/components/guard';
import { IsFavoriteIcon } from '@affine/core/components/pure/icons';
import { useSpreadsheetMode } from '@affine/core/components/spreadsheet/spreadsheet';
import { useSpreadsheetCsv } from '@affine/core/components/spreadsheet/use-csv';
import { useDefaultModeOptions } from '@affine/core/components/spreadsheet/use-default-mode-options';
import { DocInfoSheet } from '@affine/core/mobile/components';
import { MobileTocMenu } from '@affine/core/mobile/components/toc-menu';
import { DocService } from '@affine/core/modules/doc';
import { EditorService } from '@affine/core/modules/editor';
import { ViewService } from '@affine/core/modules/workbench/services/view';
import { preventDefault } from '@affine/core/utils';
import { useOpenWelcomeGuide } from '@affine/core/utils/use-editor-workshop';
import { useI18n } from '@affine/i18n';
import { track } from '@affine/track';
import {
  ChartPanelIcon,
  DeleteIcon,
  ExportIcon,
  ImportIcon,
  InformationIcon,
  MoreHorizontalIcon,
  TocIcon,
} from '@blocksuite/icons/rc';
import { useLiveData, useService } from '@toeverything/infra';
import { truncate } from 'lodash-es';
import { useCallback, useEffect } from 'react';

import { MobileBackCoordinator } from '../../../modules/back-coordinator';
import { JournalConflictsMenuItem } from './menu/journal-conflicts';
import { JournalTodayActivityMenuItem } from './menu/journal-today-activity';
import { EditorModeSwitch } from './menu/mode-switch';
import * as styles from './page-header-more-button.css';

export const PageHeaderMenuButton = ({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) => {
  const t = useI18n();

  const doc = useService(DocService).doc;
  const docId = doc?.id;
  const canEdit = useGuard('Doc_Update', docId);

  const editorService = useService(EditorService);
  const editorContainer = useLiveData(editorService.editor.editorContainer$);

  const location = useLiveData(useService(ViewService).view.location$);

  const isInTrash = useLiveData(
    editorService.editor.doc.meta$.map(meta => meta.trash)
  );
  const defaultModes = useDefaultModeOptions(editorService.editor);
  const title = useLiveData(editorService.editor.doc.title$);

  const { favorite, toggleFavorite } = useFavorite(docId);
  const { openConfirmModal } = useConfirmModal();
  const backCoordinator = useService(MobileBackCoordinator);

  const handleMenuOpenChange = useCallback(
    (open: boolean) => {
      if (open) {
        track.$.header.docOptions.open();
      }
      onOpenChange(open);
    },
    [onOpenChange]
  );
  useEffect(() => {
    // Close the menu if the location changes or the document is trashed.
    handleMenuOpenChange(false);
  }, [handleMenuOpenChange, isInTrash, location.pathname]);

  const handleToggleFavorite = useCallback(() => {
    track.$.header.docOptions.toggleFavorite();
    toggleFavorite();
  }, [toggleFavorite]);

  const handleMoveToTrash = useCallback(() => {
    if (!doc) {
      return;
    }
    openConfirmModal({
      title: t['com.affine.moveToTrash.title'](),
      description: t['com.affine.moveToTrash.confirmModal.description']({
        title: truncate(doc.title$.value, { length: 64 }),
      }),
      confirmText: t['com.affine.moveToTrash.confirmModal.confirm'](),
      cancelText: t['com.affine.moveToTrash.confirmModal.cancel'](),
      confirmButtonOptions: {
        variant: 'error',
      },
      async onConfirm() {
        await doc.moveToTrash();
        track.$.navigationPanel.docs.deleteDoc({
          control: 'button',
        });
        toast(t['com.affine.toastMessage.movedTrash']());
        if (!backCoordinator.request('ui-back')) {
          backCoordinator.request('ui-up');
        }
      },
    });
  }, [backCoordinator, doc, openConfirmModal, t]);

  const sheetOpen = useSpreadsheetMode(editorService.editor);
  const openChartExample = useOpenChartExample();
  const openWelcomeGuide = useOpenWelcomeGuide();
  const readonly = useLiveData(editorService.editor.readOnlyMode$);
  const { importCsv, exportCsv } = useSpreadsheetCsv(
    editorService.editor,
    !!canEdit && !readonly && !isInTrash
  );
  const EditMenu = (
    <>
      <EditorModeSwitch />
      <JournalTodayActivityMenuItem suffix={<MenuSeparator />} />
      {defaultModes.map(({ mode, Icon, onSelect, label }) => (
        <MobileMenuItem
          key={mode}
          prefixIcon={<Icon />}
          data-testid={`editor-option-menu-${mode}`}
          onSelect={onSelect}
          disabled={!canEdit || !!readonly || isInTrash}
        >
          {label}
        </MobileMenuItem>
      ))}
      <MobileMenuItem
        data-testid="editor-option-menu-favorite"
        onSelect={handleToggleFavorite}
        prefixIcon={<IsFavoriteIcon favorite={favorite} />}
      >
        {favorite
          ? t['com.affine.favoritePageOperation.remove']()
          : t['com.affine.favoritePageOperation.add']()}
      </MobileMenuItem>
      <MenuSeparator />
      <MenuSub
        triggerOptions={{
          prefixIcon: <InformationIcon />,
          onClick: preventDefault,
        }}
        title={title ?? t['unnamed']()}
        items={<DocInfoSheet docId={docId} />}
      >
        <span>{t['com.affine.page-properties.page-info.view']()}</span>
      </MenuSub>
      <MobileMenu
        title={t['com.affine.header.menu.toc']()}
        items={
          <div className={styles.outlinePanel}>
            <MobileTocMenu editor={editorContainer?.host ?? null} />
          </div>
        }
      >
        <MobileMenuItem prefixIcon={<TocIcon />} onClick={preventDefault}>
          <span>{t['com.affine.header.option.view-toc']()}</span>
        </MobileMenuItem>
      </MobileMenu>
      <JournalConflictsMenuItem />
      {!sheetOpen && (
        <MobileMenuItem
          prefixIcon={<ChartPanelIcon />}
          data-testid="insert-chart"
          onSelect={() => {
            void placeEditorChart(
              editorService.editor,
              editorService.editor.mode$.value
            ).catch(() =>
              toast(t['com.affine.spreadsheet.chart.insert-error']())
            );
          }}
          disabled={!canEdit || readonly}
        >
          {t['com.affine.spreadsheet.chart.insert']()}
        </MobileMenuItem>
      )}
      <MobileMenuItem
        prefixIcon={<ChartPanelIcon />}
        data-testid="open-chart-example"
        onSelect={openChartExample}
        disabled={!openChartExample}
      >
        {t['com.affine.spreadsheet.example.title']()}
      </MobileMenuItem>
      {openWelcomeGuide && (
        <MobileMenuItem
          prefixIcon={<InformationIcon />}
          data-testid="mobile-welcome-guide"
          onSelect={() => {
            openWelcomeGuide().catch(console.error);
          }}
        >
          {t['com.affine.workshop.menu']()}
        </MobileMenuItem>
      )}
      {sheetOpen && (
        <>
          <MobileMenuItem
            prefixIcon={<ImportIcon />}
            data-testid="import-csv"
            onSelect={importCsv}
            disabled={!canEdit || readonly}
          >
            {t['com.affine.spreadsheet.csv.import']()}
          </MobileMenuItem>
          <MobileMenuItem
            prefixIcon={<ExportIcon />}
            data-testid="export-to-csv"
            onSelect={exportCsv}
          >
            {t['com.affine.spreadsheet.csv.export']()}
          </MobileMenuItem>
        </>
      )}
      <Guard docId={docId} permission="Doc_Trash">
        {canMoveToTrash => (
          <MobileMenuItem
            prefixIcon={<DeleteIcon />}
            type="danger"
            disabled={!canMoveToTrash}
            onSelect={handleMoveToTrash}
          >
            {t['com.affine.moveToTrash.title']()}
          </MobileMenuItem>
        )}
      </Guard>
    </>
  );
  if (isInTrash) {
    return null;
  }
  return (
    <MobileMenu
      items={EditMenu}
      contentOptions={{
        align: 'center',
      }}
      rootOptions={{
        open,
        onOpenChange: handleMenuOpenChange,
      }}
    >
      <IconButton
        size={24}
        data-testid="detail-page-header-more-button"
        className={styles.iconButton}
      >
        <MoreHorizontalIcon />
      </IconButton>
    </MobileMenu>
  );
};
