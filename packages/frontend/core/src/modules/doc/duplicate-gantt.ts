import { DatabaseBlockDataSource } from '@blocksuite/affine/blocks/database';
import type { DatabaseBlockModel } from '@blocksuite/affine/model';
import { type Store, Text } from '@blocksuite/affine/store';

import { displayValue, patchText } from '../../blocksuite/linked-data/data';
import { resolveScheduleFields } from '../../blocksuite/linked-data/gantt-data';
import {
  isScheduleLayout,
  linkedDataFlavour,
  type LinkedDataModel,
} from '../../blocksuite/linked-data/model';
import { remapDependencyTokens } from './duplicate-references';

type Plan = {
  databaseId: string;
  field: string;
  mappings: Map<string, string>[];
};

// Explicit task identifiers are values, not BlockSuite row IDs, and are
// intentionally copied unchanged. Only fallback row IDs are regenerated.
export function duplicateScheduleDependencies(
  source: Store,
  blockIds: ReadonlyMap<string, string>
) {
  const plans = new Map<string, Plan>();
  for (const block of source.getModelsByFlavour(linkedDataFlavour)) {
    const view = block as LinkedDataModel;
    const ref = view.props.source;
    if (
      !isScheduleLayout(view.props.layout) ||
      !ref ||
      ref.sheet ||
      ref.workspaceId !== source.workspace.id ||
      ref.docId !== source.id
    )
      continue;
    const databaseId = blockIds.get(ref.blockId);
    const model = source.getModelById(ref.blockId);
    if (!databaseId || model?.flavour !== 'affine:database') continue;
    const db = model as DatabaseBlockModel;
    const columns = db.props.columns.filter(
      c => c.type !== 'title' && c.type !== 'type'
    );
    const fields = resolveScheduleFields(
      {
        fields: [
          { id: 'title', name: 'Title' },
          ...columns.map(c => ({ id: c.id, name: c.name })),
        ],
        rows: [],
      },
      view.props.ganttFields
    );
    const field = fields.dependencies;
    if (!field) continue;
    const data = new DatabaseBlockDataSource(db);
    const idColumn = columns.find(c => c.id === fields.id);
    const explicit = new Map(
      db.children.map(row => [
        row.id,
        fields.id === 'title'
          ? (row.text?.toString().trim() ?? '')
          : idColumn
            ? displayValue(
                idColumn,
                data.cellValueGet(row.id, idColumn.id)
              ).trim()
            : '',
      ])
    );
    const values = new Set([...explicit.values()].filter(Boolean));
    const mapping = new Map<string, string>();
    for (const [rowId, value] of explicit) {
      const newId = blockIds.get(rowId);
      if (!value && !values.has(rowId) && newId) mapping.set(rowId, newId);
    }
    const key = JSON.stringify([databaseId, field]);
    const plan = plans.get(key) ?? { databaseId, field, mappings: [] };
    plan.mappings.push(mapping);
    plans.set(key, plan);
  }
  return [...plans.values()];
}

// Apply only to the new, local database. Never resolve or copy external
// source content. Ambiguous mappings from multiple views are left intact.
export function remapCopiedScheduleDependencies(target: Store, plans: Plan[]) {
  for (const { databaseId, field, mappings } of plans) {
    if (!mappings.some(mapping => mapping.size)) continue;
    const model = target.getModelById(databaseId);
    if (model?.flavour !== 'affine:database') continue;
    const db = model as DatabaseBlockModel;
    for (const row of db.children) {
      const raw =
        field === 'title' ? row.text : db.props.cells[row.id]?.[field]?.value;
      if (!(raw instanceof Text)) continue;
      const before = raw.toString();
      const after = remapDependencyTokens(before, mappings);
      if (before !== after) patchText(raw, before, after);
    }
  }
}
