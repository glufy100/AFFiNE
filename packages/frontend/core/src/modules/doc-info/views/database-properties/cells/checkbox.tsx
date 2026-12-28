import { CheckboxValue } from '@affine/core/components/workspace-property-types/checkbox';
import type { LiveData } from '@toeverything/infra';
import { useLiveData } from '@toeverything/infra';

import type { DatabaseCellRendererProps } from '../../../types';
import { useScalarAuthority } from './authority';

export const CheckboxCell = ({
  cell,
  rowId,
  dataSource,
  onChange,
}: DatabaseCellRendererProps) => {
  const authority = useScalarAuthority({ cell, rowId, dataSource, onChange });
  const value = useLiveData(cell.value$ as LiveData<boolean>);
  return (
    <CheckboxValue
      // todo(pengx17): better internal impl
      value={value ? 'true' : 'false'}
      readonly={authority.readonly}
      onChange={v => {
        if (!authority.canWrite()) return;
        if (
          !dataSource.cellValueChange(
            rowId,
            cell.property.id,
            v === 'true',
            authority.writer
          )
        )
          return;
        onChange?.(v === 'true');
      }}
    />
  );
};
