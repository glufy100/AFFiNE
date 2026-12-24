import { useConfirmModal } from '@affine/component';
import { useI18n } from '@affine/i18n';
import { InformationFillDuotoneIcon } from '@blocksuite/icons/rc';
import { useLiveData, useService } from '@toeverything/infra';
import { useEffect } from 'react';

import { type WorkspaceMetadata, WorkspacesService } from '../../workspace';
import { WorkspaceQuotaService } from '../services/quota';
import * as styles from './styles.css';

export const QuotaCheck = ({
  workspaceMeta,
}: {
  workspaceMeta: WorkspaceMetadata;
}) => {
  const { openConfirmModal } = useConfirmModal();
  const workspacesService = useService(WorkspacesService);
  const workspaceQuota = useService(WorkspaceQuotaService).quota;
  const workspaceProfile = workspacesService.getProfile(workspaceMeta);
  const quota = useLiveData(workspaceQuota.quota$);
  const usedPercent = useLiveData(workspaceQuota.percent$);
  const profile = useLiveData(workspaceProfile.profile$);
  const isOwner = profile?.isOwner;
  const isTeam = profile?.isTeam;
  const t = useI18n();

  useEffect(() => {
    workspaceQuota?.revalidate();
  }, [workspaceQuota]);

  useEffect(() => {
    if (workspaceMeta.flavour === 'local' || !quota || isTeam) {
      return;
    }
    const memberOverflow = quota.overcapacityMemberCount > 0;
    const storageOverflow = usedPercent && usedPercent >= 100;
    if (!memberOverflow && !storageOverflow) return;

    const issue =
      memberOverflow && storageOverflow
        ? 'both'
        : memberOverflow
          ? 'member'
          : 'storage';
    const audience = isOwner ? 'owner' : 'member';
    openConfirmModal({
      title: <Title title={t['com.affine.payment.sync-paused.title']()} />,
      description: t.t(messages[audience][issue]),
      confirmText: t['Got it'](),
      onCancel: false,
      confirmButtonOptions: { variant: 'primary' },
    });
  }, [
    isOwner,
    isTeam,
    openConfirmModal,
    quota,
    t,
    usedPercent,
    workspaceMeta.flavour,
  ]);
  return null;
};

const messages = {
  owner: {
    both: 'com.affine.payment.sync-paused.owner.both.tips-1',
    storage: 'com.affine.payment.sync-paused.owner.storage.tips-1',
    member: 'com.affine.payment.sync-paused.owner.member.tips-1',
  },
  member: {
    both: 'com.affine.payment.sync-paused.member.both.description',
    storage: 'com.affine.payment.storage-limit.description.member',
    member: 'error.MEMBER_QUOTA_EXCEEDED',
  },
} as const;

const Title = ({ title }: { title: string }) => {
  return (
    <div className={styles.modalTitle}>
      <InformationFillDuotoneIcon className={styles.errorIcon} />
      {title}
    </div>
  );
};
