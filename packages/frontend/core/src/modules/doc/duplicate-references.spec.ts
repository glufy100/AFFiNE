import type { BlockSnapshot, SliceSnapshot } from '@blocksuite/affine/store';
import { describe, expect, it } from 'vitest';

import {
  prepareDuplicateReferences,
  remapDependencyTokens,
} from './duplicate-references';

const block = (
  id: string,
  flavour: string,
  props: Record<string, unknown> = {},
  children: BlockSnapshot[] = []
): BlockSnapshot => ({
  type: 'block',
  id,
  flavour,
  props,
  children,
});

describe('document duplicate reference identity', () => {
  it('preallocates all block identities, redirects self views, leaves external ones untouched', () => {
    const local = { workspaceId: 'w', docId: 'original', blockId: 'db' };
    const external = { workspaceId: 'w', docId: 'outside', blockId: 'db' };
    const gantt = block('view', 'affine:linked-data', {
      source: local,
      ganttFields: { duration: 'column', id: 'task-id' },
    });
    const other = block('external-view', 'affine:linked-data', {
      source: external,
    });
    const sheet = block('sheet-view', 'affine:linked-data', {
      source: { workspaceId: 'w', docId: 'original', blockId: '', sheet: true },
    });
    const missing = block('broken', 'affine:linked-data', {
      source: { ...local, blockId: 'missing' },
    });
    const db = block('db', 'affine:database', {}, [
      block('row', 'affine:paragraph'),
    ]);
    const button = block('button', 'affine:action-button', {
      config: {
        actions: [
          {
            kind: 'statusAction',
            database: 'db',
            row: 'row',
            column: 'column',
            value: 'status',
          },
        ],
      },
    });
    const chart = block('chart', 'affine:chart', {
      linkedChart: { sourceDocId: 'original', values: 'A1:A2' },
    });
    const snapshot: SliceSnapshot = {
      type: 'slice',
      pageId: 'original',
      workspaceId: 'w',
      content: [gantt, other, sheet, missing, db, button, chart],
    };
    let n = 0;
    const ids = new Map<string, string>();
    const result = prepareDuplicateReferences(
      snapshot,
      'copy',
      () => 'new-' + ++n,
      ids
    );
    expect(gantt.props.source).toEqual({
      ...local,
      docId: 'copy',
      blockId: ids.get('db'),
    });
    expect(gantt.props.ganttFields).toEqual({
      duration: 'column',
      id: 'task-id',
    });
    expect(other.props.source).toEqual(external);
    expect(sheet.props.source).toMatchObject({
      docId: 'copy',
      blockId: '',
      sheet: true,
    });
    expect(missing.props.source).toBeNull();
    expect(chart.props.linkedChart).toEqual({
      sourceDocId: 'copy',
      values: 'A1:A2',
    });
    expect(button.props.config).toMatchObject({
      actions: [
        {
          database: ids.get('db'),
          row: ids.get('row'),
          column: 'column',
          value: 'status',
        },
      ],
    });
    expect(result.blockIds).toBe(ids);
    expect(local.docId).toBe('original');
  });

  it('resolves the copied surface and primitive key without relying on root order', () => {
    const shape = { type: 'shape', id: 'shape-old' };
    const connector = { type: 'connector', id: 'wire-old' };
    const surface = block('surface-old', 'affine:surface', {
      elements: { 'shape-old': shape, 'wire-old': connector },
    });
    const plan = prepareDuplicateReferences(
      {
        type: 'slice',
        workspaceId: 'w',
        pageId: 'original',
        content: [surface],
      },
      'copy',
      () => 'surface-new',
      new Map()
    );
    // Import middleware mutates the same snapshot nodes and may rename keys.
    surface.id = 'surface-new';
    shape.id = 'shape-new';
    surface.props.elements = { 'shape-new': shape, 'wire-old': connector };
    expect(plan.element('shape-old', 'shape')).toEqual({
      id: 'shape-new',
      surfaceId: 'surface-new',
    });
    expect(plan.element('wire-old', 'connector')).toEqual({
      id: 'wire-old',
      surfaceId: 'surface-new',
    });
    expect(plan.element('wire-old', 'shape')).toBeUndefined();
  });

  it('remaps only exact fallback dependency IDs and keeps ambiguous or explicit ones', () => {
    expect(
      remapDependencyTokens(' row-a ; task-b,\nrow-c ', [
        new Map([
          ['row-a', 'new-a'],
          ['row-c', 'new-c'],
        ]),
      ])
    ).toBe(' new-a ; task-b,\nnew-c ');
    expect(
      remapDependencyTokens('row-a, row-b', [
        new Map([['row-a', 'new-a']]),
        new Map(),
      ])
    ).toBe('row-a, row-b');
  });
});

it('copies group instances as references: redirects local definitions and preserves external refs', () => {
  const local = { workspaceId: 'w', docId: 'original', groupId: 'group' };
  const external = { ...local, docId: 'remote' };
  const own = block('instance', 'affine:component-instance', {
    source: local,
    xywh: '[1,2,3,4]',
  });
  const other = block('other', 'affine:component-instance', {
    source: external,
  });
  const missing = block('missing', 'affine:component-instance', {
    source: { ...local, groupId: 'gone' },
  });
  const surface = block(
    'surface',
    'affine:surface',
    { elements: { group: { type: 'group', children: { json: {} } } } },
    [own, other, missing]
  );
  let n = 0;
  prepareDuplicateReferences(
    { type: 'slice', pageId: 'original', workspaceId: 'w', content: [surface] },
    'copy',
    () => String(++n),
    new Map()
  );
  expect(own.props).toEqual({
    source: { ...local, docId: 'copy' },
    xywh: '[1,2,3,4]',
  });
  expect(other.props.source).toEqual(external);
  expect(missing.props.source).toBeNull();
});
