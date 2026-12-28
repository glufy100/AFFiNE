import { patchText } from '@affine/core/blocksuite/linked-data/data';
import { protectedChart } from '@affine/core/components/spreadsheet/live-values';
import { spreadsheetMap } from '@affine/core/modules/doc/spreadsheet-storage';
import { type BlockModel, type Store, Text } from '@blocksuite/affine/store';

import {
  type Args,
  type Call,
  container,
  McpError,
  pageOf,
  requireBlock,
} from './access';

type Line = Args<'add_blocks'>['blocks'][number];

function insert(store: Store, parent: string, line: Line, index?: number) {
  const text = new Text(
    line.bold || line.italic
      ? [
          {
            insert: line.text,
            attributes: {
              ...(line.bold ? { bold: true as const } : {}),
              ...(line.italic ? { italic: true as const } : {}),
            },
          },
        ]
      : line.text
  );
  switch (line.kind) {
    case 'divider':
      return store.addBlock('affine:divider', {}, parent, index);
    case 'code':
      return store.addBlock(
        'affine:code',
        { text, language: line.language ?? 'plaintext' },
        parent,
        index
      );
    case 'bulleted':
    case 'numbered':
    case 'todo':
      return store.addBlock(
        'affine:list',
        { text, type: line.kind, checked: line.checked ?? false },
        parent,
        index
      );
    case 'toggle':
      return store.addBlock(
        'affine:paragraph',
        { text, foldable: true, collapsed: line.collapsed ?? false },
        parent,
        index
      );
    default:
      return store.addBlock(
        'affine:paragraph',
        { text, type: line.kind },
        parent,
        index
      );
  }
}

export function walk(store: Store) {
  const stack: BlockModel[] = [...(store.root?.children ?? [])].reverse();
  const blocks: BlockModel[] = [];
  const seen = new Set<string>();
  while (stack.length) {
    const block = stack.pop();
    if (!block || seen.has(block.id)) continue;
    seen.add(block.id);
    blocks.push(block);
    for (let i = block.children.length - 1; i >= 0; i--)
      stack.push(block.children[i]);
  }
  return blocks;
}

// Report only supported inline attributes. A page mention is a one-character
// reference in the current document, not a request to read another page.
function marks(block: BlockModel) {
  if (
    !block.text ||
    !['affine:paragraph', 'affine:list'].includes(block.flavour)
  )
    return;
  let start = 0;
  const ranges = [];
  for (const delta of block.text.toDelta()) {
    if (start >= 12000) break;
    const end =
      start + (typeof delta.insert === 'string' ? delta.insert.length : 1);
    const attrs = delta.attributes as Record<string, unknown> | undefined;
    if (attrs) {
      const style = Object.fromEntries(
        ['bold', 'italic', 'underline', 'strike', 'code', 'link']
          .filter(key => attrs[key])
          .map(key => [key, attrs[key]])
      );
      const reference = attrs.reference as
        | { type?: string; pageId?: string }
        | undefined;
      if (reference?.type === 'LinkedPage')
        style.targetDocId = reference.pageId;
      if (Object.keys(style).length) ranges.push({ start, end, ...style });
    }
    start = end;
  }
  return ranges.length ? ranges : undefined;
}

function summary(block: BlockModel) {
  const p = block.props as Record<string, unknown>;
  const info = {
    blockId: block.id,
    parentId: block.parent?.id,
    flavour: block.flavour,
    type: p.type,
    text: block.text?.toString().slice(0, 12000),
    marks: marks(block),
    checked: p.checked,
    foldable: p.foldable,
    collapsed: p.collapsed,
    language: p.language,
  };
  if (block.flavour === 'affine:linked-data')
    return {
      ...info,
      source: p.source,
      layout: p.layout,
      kind: p.kind,
      filter: p.filter,
      order: p.order,
      tiles: p.tiles,
    };
  if (block.flavour === 'affine:action-button')
    return { ...info, config: p.config };
  return info;
}

function move(store: Store, block: BlockModel, args: Args<'move_block'>) {
  const origin = block.parent;
  if (
    !origin ||
    ![
      'affine:note',
      'affine:column',
      'affine:paragraph',
      'affine:list',
    ].includes(origin.flavour) ||
    ['affine:note', 'affine:surface', 'affine:column'].includes(block.flavour)
  )
    throw new McpError('Choose a content block inside a note.');
  const parent = container(store, args.parentId ?? origin.id, true);
  // BlockSuite validates flavours but does not detect moving into a descendant.
  const seen = new Set([block.id]);
  for (
    let node: BlockModel | null | undefined = parent;
    node;
    node = node.parent
  ) {
    if (seen.has(node.id)) throw new McpError('A block cannot contain itself.');
    seen.add(node.id);
    if ((node.props as Record<string, unknown>).lockedBySelf)
      throw new McpError('Locked destination.');
  }
  const before = args.beforeBlockId
    ? requireBlock(store, args.beforeBlockId)
    : null;
  if (before && (before.id === block.id || before.parent?.id !== parent.id))
    throw new McpError('Choose a different sibling in the destination.');
  store.moveBlocks([block], parent, before);
  return { blockId: block.id, parentId: parent.id };
}

function offset(value: string, index: number) {
  if (
    index > value.length ||
    (index > 0 &&
      /[\uD800-\uDBFF]/.test(value[index - 1]) &&
      /[\uDC00-\uDFFF]/.test(value[index]))
  )
    throw new McpError('Invalid text offset.');
  return index;
}

function planFormat(block: BlockModel, args: Args<'format_block'>) {
  const { kind, expectedText, link } = args;
  const start = offset(expectedText, args.start ?? 0);
  const end = offset(expectedText, args.end ?? expectedText.length);
  const style: Record<string, unknown> = {};
  for (const key of [
    'bold',
    'italic',
    'underline',
    'strike',
    'code',
  ] as const) {
    if (args[key] !== undefined) style[key] = args[key] || null;
  }
  if (link !== undefined) style.link = link;
  const inline = Object.keys(style).length > 0;
  if (!kind && !inline) throw new McpError('Choose a format.');
  if (inline && start >= end) throw new McpError('Select a non-empty range.');
  if (
    link &&
    marks(block)?.some(
      m => 'targetDocId' in m && m.start < end && m.end > start
    )
  )
    throw new McpError('Do not replace a page mention with a URL.');
  let props;
  if (kind) {
    const list = ['bulleted', 'numbered', 'todo'].includes(kind);
    if (list !== (block.flavour === 'affine:list'))
      throw new McpError(
        'Choose a kind within the current paragraph or list family.'
      );
    props = list
      ? { type: kind }
      : kind === 'toggle'
        ? { type: 'text', foldable: true }
        : { type: kind, foldable: false, collapsed: false };
  }
  return {
    props,
    applyInline() {
      if (inline) block.text?.format(start, end - start, style);
    },
  };
}

function requireMutation(
  store: Store,
  operation: Parameters<Store['checkMutation']>[0]
) {
  const reason = store.checkMutation(operation);
  if (reason) throw new McpError(reason, 'BLOCK_LOCKED');
}
type NoteChange = Args<'batch_blocks'>['operations'][number];

function notePlan(store: Store, op: NoteChange) {
  const block = requireBlock(store, op.blockId);
  const seen = new Set<string>();
  for (
    let node: BlockModel | null | undefined = block;
    node;
    node = node.parent
  ) {
    if (seen.has(node.id) || node.flavour === 'affine:database')
      throw new McpError('Choose a note block outside a database.');
    seen.add(node.id);
    if ((node.props as Record<string, unknown>).lockedBySelf)
      throw new McpError('Locked block or parent.', 'BLOCK_LOCKED');
    if (node.flavour === 'affine:note') break;
    if (!node.parent) throw new McpError('Choose a block inside a note.');
  }
  const { expectedText, checked, collapsed, format } = op;
  const text = block.text;
  if (
    !text ||
    !['affine:paragraph', 'affine:list', 'affine:code'].includes(block.flavour)
  )
    throw new McpError('Choose a paragraph, list item or code block.');
  if (text.toString() !== expectedText || text.length !== expectedText.length)
    throw new McpError(
      'Block text changed. Read list_blocks again.',
      'TEXT_CONFLICT'
    );
  const props = block.props as Record<string, unknown>;
  const next = op.text ?? expectedText;
  if (
    next === expectedText &&
    checked === undefined &&
    collapsed === undefined &&
    !format
  )
    throw new McpError('Supply a change for each block.');
  if (checked !== undefined && (format?.kind ?? props.type) !== 'todo')
    throw new McpError('Select a task to change checked.');
  if (
    collapsed !== undefined &&
    !(format?.kind ? format.kind === 'toggle' : props.foldable)
  )
    throw new McpError('Select a collapsible paragraph.');
  if (format && block.flavour === 'affine:code')
    throw new McpError('Choose a paragraph or list for formatting.');
  if (
    format?.link &&
    next !== expectedText &&
    marks(block)?.some(m => 'targetDocId' in m)
  )
    throw new McpError(
      'Edit text and add links separately on blocks with page mentions.'
    );
  const style =
    format &&
    planFormat(block, {
      ...format,
      blockId: block.id,
      docId: store.id,
      expectedText: next,
    });
  const updates = {
    ...style?.props,
    ...(checked !== undefined ? { checked } : {}),
    ...(collapsed !== undefined ? { collapsed } : {}),
  };
  requireMutation(store, {
    kind: 'update',
    blockId: block.id,
    properties: [
      ...Object.keys(updates),
      ...(next !== expectedText ? ['text'] : []),
      ...(style ? ['text'] : []),
    ],
  });
  const before = {
    text: expectedText,
    type: props.type,
    checked: props.checked,
    foldable: props.foldable,
    collapsed: props.collapsed,
  };
  return {
    result: {
      blockId: block.id,
      before,
      after: { ...before, ...updates, text: next },
      format,
    },
    apply() {
      if (next !== expectedText) patchText(text, expectedText, next);
      if (Object.keys(updates).length) store.updateBlock(block, updates);
      style?.applyInline();
    },
  };
}

export function batchBlocks(store: Store, args: Args<'batch_blocks'>) {
  const preview = args.preview !== false;
  if (!preview && !args.expectedRevision)
    throw new McpError(
      'Preview first and supply expectedRevision.',
      'REVISION_REQUIRED'
    );
  // Resolve every target against the same snapshot. No temporary writes or
  // editor undo entries are needed to calculate the before/after preview.
  const seen = new Set<string>();
  const plans = args.operations.map((op, index) => {
    try {
      if (seen.has(op.blockId))
        throw new McpError(
          'Combine changes to the same block.',
          'DUPLICATE_TARGET'
        );
      seen.add(op.blockId);
      return notePlan(store, op);
    } catch (error) {
      if (!(error instanceof McpError)) throw error;
      throw new McpError(error.message, error.code, {
        blockId: op.blockId,
        field: 'operations.' + index,
      });
    }
  });
  const results = plans.map(p => p.result);
  if (JSON.stringify(results).length > 2_500_000)
    throw new McpError(
      'Split this batch into smaller requests.',
      'BATCH_LIMIT'
    );
  if (!preview) {
    store.captureSync();
    try {
      // Propagate exceptions to the session recorder for rollback.
      store.spaceDoc.transact(() => {
        for (const plan of plans) plan.apply();
      }, store.spaceDoc.clientID);
    } finally {
      store.captureSync();
    }
  }
  return { preview, results };
}

export function editNote(
  store: Store,
  call: Call<
    | 'batch_blocks'
    | 'move_block'
    | 'format_block'
    | 'insert_page_mention'
    | 'list_blocks'
    | 'add_columns'
    | 'add_blocks'
    | 'edit_block'
    | 'delete_block'
  >
) {
  if (call.name === 'batch_blocks') return batchBlocks(store, call.args);
  if (call.name === 'list_blocks') {
    const page = pageOf(walk(store), call.args.offset, 25);
    return { ...page, results: page.results.map(summary) };
  }
  store.captureSync();
  try {
    if (call.name === 'add_columns') {
      const { parentId, columns } = call.args;
      const parent = container(store, parentId);
      if (parent.flavour !== 'affine:note')
        throw new McpError('Put columns directly in a note.');
      const blockId = store.addBlock('affine:columns', {}, parent);
      return {
        blockId,
        columns: columns.map(lines => {
          const columnId = store.addBlock('affine:column', {}, blockId);
          return {
            columnId,
            blocks: lines.map(line => insert(store, columnId, line)),
          };
        }),
      };
    }
    if (call.name === 'add_blocks') {
      const { parentId, blocks, index } = call.args;
      const parent = container(store, parentId, true);
      if (index !== undefined && index > parent.children.length)
        throw new McpError('Insertion index is out of bounds.');
      return {
        blocks: blocks.map((line, i) =>
          insert(
            store,
            parent.id,
            line,
            index === undefined ? undefined : index + i
          )
        ),
      };
    }
    const block = requireBlock(store, call.args.blockId);
    if (block.parent?.flavour === 'affine:database')
      throw new McpError('Use the database row tools.');
    if ((block.props as Record<string, unknown>).lockedBySelf)
      throw new McpError('Locked block.');
    if (call.name === 'move_block') return move(store, block, call.args);
    if (call.name === 'delete_block') {
      if (
        block.flavour === 'affine:chart' &&
        protectedChart(spreadsheetMap(store.spaceDoc), block.id)
      )
        throw new McpError('Use delete_chart to verify references.', 'IN_USE');
      if (
        block.flavour !== call.args.flavour ||
        block.children.length ||
        ![
          'affine:paragraph',
          'affine:list',
          'affine:code',
          'affine:divider',
          'affine:chart',
          'affine:linked-data',
          'affine:action-button',
          'affine:image',
          'affine:attachment',
        ].includes(block.flavour)
      )
        throw new McpError(
          'Only a matching leaf content block can be removed.'
        );
      requireMutation(store, { kind: 'delete', blockId: block.id });
      store.deleteBlock(block);
      return { removed: block.id };
    }
    const { expectedText } = call.args;
    if (
      !['affine:paragraph', 'affine:list', 'affine:code'].includes(
        block.flavour
      ) ||
      !block.text ||
      block.text.toString() !== expectedText ||
      block.text.length !== expectedText.length
    )
      throw new McpError('Block or text changed. Inspect list_blocks first.');
    const p = block.props as Record<string, unknown>;
    if (call.name !== 'edit_block' && block.flavour === 'affine:code')
      throw new McpError('Choose a paragraph or list.');
    if (call.name === 'format_block') {
      const plan = planFormat(block, call.args);
      requireMutation(store, {
        kind: 'update',
        blockId: block.id,
        properties: [...Object.keys(plan.props ?? {}), 'text'],
      });
      if (plan.props) store.updateBlock(block, plan.props);
      plan.applyInline();
      return summary(block);
    }
    if (call.name === 'insert_page_mention') {
      requireMutation(store, {
        kind: 'update',
        blockId: block.id,
        properties: ['text'],
      });
      const at = offset(expectedText, call.args.at ?? expectedText.length);
      block.text.insert(' ', at, {
        reference: { type: 'LinkedPage', pageId: call.args.targetDocId },
      });
      return summary(block);
    }
    const { text, checked, collapsed } = call.args;
    if (checked !== undefined && p.type !== 'todo')
      throw new McpError('Select a task to change checked.');
    if (collapsed !== undefined && !p.foldable)
      throw new McpError('Select a collapsible paragraph.');
    requireMutation(store, {
      kind: 'update',
      blockId: block.id,
      properties: [
        ...(text !== undefined ? ['text'] : []),
        ...(checked !== undefined ? ['checked'] : []),
        ...(collapsed !== undefined ? ['collapsed'] : []),
      ],
    });
    if (text !== undefined) patchText(block.text, expectedText, text);
    if (checked !== undefined) store.updateBlock(block, { checked });
    if (collapsed !== undefined) store.updateBlock(block, { collapsed });
    return summary(block);
  } finally {
    store.captureSync();
  }
}
