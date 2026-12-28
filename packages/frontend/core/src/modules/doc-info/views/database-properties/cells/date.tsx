import { DateValue } from '@affine/core/components/workspace-property-types/date';
import type { LiveData } from '@toeverything/infra';
import { useLiveData } from '@toeverything/infra';
import dayjs from 'dayjs';

import type { DatabaseCellRendererProps } from '../../../types';
import { useScalarAuthority } from './authority';

const toInternalDateString = (date: unknown) => {
  if (typeof date !== 'string' && typeof date !== 'number') {
    return '';
  }
  return dayjs(date).format('YYYY-MM-DD');
};

const fromInternalDateString = (date: string) => {
  return dayjs(date).toDate().getTime();
};

export const DateCell = ({
  cell,
  rowId,
  dataSource,
  onChange,
}: DatabaseCellRendererProps) => {
  const authority = useScalarAuthority({ cell, rowId, dataSource, onChange });
  const value = useLiveData(
    cell.value$ as LiveData<number | string | undefined>
  );
  const date = value ? toInternalDateString(value) : '';
  return (
    <DateValue
      value={date}
      readonly={authority.readonly}
      onChange={v => {
        if (!authority.canWrite()) return;
        if (
          !dataSource.cellValueChange(
            rowId,
            cell.property.id,
            fromInternalDateString(v),
            authority.writer
          )
        )
          return;
        onChange?.(fromInternalDateString(v));
      }}
    />
  );
};
