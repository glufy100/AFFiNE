import { Progress, PropertyValue } from '@affine/component';
import { ConfigModal } from '@affine/core/components/mobile';
import { ProgressIcon } from '@blocksuite/icons/rc';
import type { LiveData } from '@toeverything/infra';
import { useLiveData } from '@toeverything/infra';
import { useEffect, useState } from 'react';

import type { DatabaseCellRendererProps } from '../../../types';
import { useScalarAuthority } from './authority';
import * as styles from './progress.css';

const DesktopProgressCell = ({
  cell,
  dataSource,
  rowId,
  onChange,
}: DatabaseCellRendererProps) => {
  const authority = useScalarAuthority({ cell, rowId, dataSource, onChange });
  const value = useLiveData(cell.value$ as LiveData<number>);
  const [localValue, setLocalValue] = useState(value || 0);

  useEffect(() => {
    setLocalValue(value || 0);
  }, [value]);

  if (authority.readonly)
    return (
      <PropertyValue hoverable={false}>
        <Progress value={value || 0} />
      </PropertyValue>
    );
  return (
    <PropertyValue hoverable={false}>
      <Progress
        value={localValue}
        onChange={v => {
          setLocalValue(v);
        }}
        onBlur={() => {
          if (
            !authority.canWrite() ||
            !dataSource.cellValueChange(
              rowId,
              cell.id,
              localValue,
              authority.writer
            )
          )
            return;
          onChange?.(localValue);
        }}
      />
    </PropertyValue>
  );
};

const MobileProgressCell = ({
  cell,
  dataSource,
  rowId,
  onChange,
}: DatabaseCellRendererProps) => {
  const authority = useScalarAuthority({ cell, rowId, dataSource, onChange });
  const value = useLiveData(cell.value$ as LiveData<number>);
  const [localValue, setLocalValue] = useState(value || 0);

  useEffect(() => {
    setLocalValue(value || 0);
  }, [value]);

  const [open, setOpen] = useState(false);
  const name = useLiveData(cell.property.name$);

  const commitChange = () => {
    if (
      !authority.canWrite() ||
      !dataSource.cellValueChange(rowId, cell.id, localValue, authority.writer)
    ) {
      setOpen(false);
      return;
    }
    onChange?.(localValue);
    setOpen(false);
  };

  return (
    <>
      <PropertyValue
        hoverable={false}
        onClick={() => {
          if (authority.canWrite()) setOpen(true);
        }}
      >
        <Progress value={value || 0} />
      </PropertyValue>

      <ConfigModal
        variant="popup"
        open={open && !authority.readonly}
        onOpenChange={setOpen}
        onDone={commitChange}
        title={
          <>
            <ProgressIcon className={styles.progressIcon} />
            {name}
          </>
        }
      >
        <Progress
          value={localValue}
          onChange={v => {
            setLocalValue(v);
          }}
        />
      </ConfigModal>
    </>
  );
};
export const ProgressCell = BUILD_CONFIG.isMobileEdition
  ? MobileProgressCell
  : DesktopProgressCell;
