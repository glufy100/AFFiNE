import { IconButton } from '@affine/component';
import { EditorService } from '@affine/core/modules/editor';
import { useI18n } from '@affine/i18n';
import { PresentationIcon } from '@blocksuite/icons/rc';
import { useLiveData, useService } from '@toeverything/infra';

export const DetailPageHeaderPresentButton = () => {
  const editorService = useService(EditorService);
  const t = useI18n();
  const isPresenting = useLiveData(editorService.editor.isPresenting$);
  const label = isPresenting
    ? t['com.affine.presentation-player.stop']()
    : t['com.affine.cmdk.affine.editor.edgeless.presentation-start']();

  return (
    <IconButton
      style={{ flexShrink: 0 }}
      size="24"
      data-testid="presentation-toggle"
      aria-label={label}
      tooltip={label}
      onClick={() => editorService.editor.togglePresentation()}
    >
      <PresentationIcon />
    </IconButton>
  );
};
