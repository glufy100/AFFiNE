import { computed } from '@preact/signals-core';
import { useMemo } from 'react';

import type { DatabaseCellRendererProps } from '../../../types';
import { useSignalValue } from '../../../utils';

export function useScalarAuthority({
  dataSource,
  rowId,
  cell,
}: DatabaseCellRendererProps) {
  const writer = dataSource.detailWriter;
  const propertyId = cell.id;
  const readonly = useSignalValue(
    useMemo(
      () =>
        computed(() => dataSource.cellReadonlyGet(rowId, propertyId, writer)),
      [dataSource, rowId, propertyId, writer]
    )
  );
  const canWrite = () => !dataSource.cellReadonlyGet(rowId, propertyId, writer);
  return { readonly, writer, canWrite };
}
