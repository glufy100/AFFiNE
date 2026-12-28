import { NumberValue } from '@affine/core/components/workspace-property-types/number';
import { useLiveData } from '@toeverything/infra';

import type { DatabaseCellRendererProps } from '../../../types';
import { useScalarAuthority } from './authority';

export const NumberCell = ({
  cell,
  rowId,
  dataSource,
  onChange,
}: DatabaseCellRendererProps) => {
  const authority = useScalarAuthority({ cell, rowId, dataSource, onChange });
  const value = useLiveData(cell.value$);
  return (
    <NumberValue
      value={value}
      readonly={authority.readonly}
      onChange={v => {
        if (!authority.canWrite()) return;
        const value = Number(v);
        if (isNaN(value)) {
          return;
        }
        if (
          !dataSource.cellValueChange(
            rowId,
            cell.property.id,
            value,
            authority.writer
          )
        )
          return;
        onChange?.(v);
      }}
    />
  );
};
