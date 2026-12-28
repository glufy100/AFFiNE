import {
  ComponentInstanceModel,
  validComponentSource,
} from '@affine/core/blocksuite/group-instance/model';
import { inspectGroup } from '@affine/core/blocksuite/group-instance/projection';
import { accepts } from '@affine/core/blocksuite/linked-data/data';
import type {
  LinkedDataModel,
  LinkedProps,
} from '@affine/core/blocksuite/linked-data/model';
import { hasSpreadsheetCells } from '@affine/core/components/spreadsheet/model';
import {
  spreadsheetKey,
  spreadsheetMap,
} from '@affine/core/modules/doc/spreadsheet-storage';
import type { DatabaseBlockModel } from '@blocksuite/affine/model';
import { type Store, Text } from '@blocksuite/affine/store';

import { type Access, type Args, McpError, withPage } from './access';
import { auditDocument, type Finding, inaccessibleSource } from './audit';
import { AuditRules } from './audit-rules';
import { walk } from './blocks';
import { candidates, location, readWithLinks, verifyRead } from './scope';

type Reference = {
  blockId: string;
  rowId?: string;
  columnId?: string;
  target?: string;
  blocks?: string[];
  view?: LinkedProps;
  component?: boolean;
  componentGroupId?: string;
};

function references(store: Store) {
  const refs: Reference[] = [];
  function mentions(
    text: Text,
    blockId: string,
    rowId?: string,
    columnId?: string
  ) {
    for (const delta of text.toDelta()) {
      const ref = (
        delta.attributes as
          | {
              reference?: {
                type?: string;
                pageId?: string;
                params?: { blockIds?: string[] };
              };
            }
          | undefined
      )?.reference;
      if (ref?.type !== 'LinkedPage') continue;
      refs.push({
        blockId,
        rowId,
        columnId,
        target: ref.pageId,
        blocks: ref.params?.blockIds,
      });
    }
  }
  for (const block of walk(store)) {
    if (block.text) mentions(block.text, block.id);
    if (block.flavour === 'affine:linked-data') {
      const view = (block as LinkedDataModel).props;
      const source = view.source;
      refs.push({
        blockId: block.id,
        view,
        target:
          source?.workspaceId === store.workspace.id ? source.docId : undefined,
      });
    } else if (block instanceof ComponentInstanceModel) {
      const source = block.props.source;
      const valid = validComponentSource(source, store.workspace.id);
      refs.push({
        blockId: block.id,
        component: true,
        target: valid ? source.docId : undefined,
        componentGroupId: valid ? source.groupId : undefined,
      });
    } else if (block.flavour === 'affine:database') {
      const { cells } = (block as DatabaseBlockModel).props;
      for (const [rowId, row] of Object.entries(cells)) {
        for (const [columnId, cell] of Object.entries(row)) {
          if (cell?.value instanceof Text)
            mentions(cell.value, block.id, rowId, columnId);
        }
      }
    }
  }
  return refs;
}

function resolves(store: Store, ref: Reference) {
  if (ref.component)
    return (
      !!ref.componentGroupId && !!inspectGroup(store, ref.componentGroupId)
    );
  const view = ref.view;
  if (!view)
    return (
      !ref.blocks ||
      (Array.isArray(ref.blocks) &&
        ref.blocks.every(
          id => typeof id === 'string' && !!store.getModelById(id)
        ))
    );
  if (!view.source) return false;
  if (view.source.sheet) return hasSpreadsheetCells(store);
  const model = store.getModelById(view.source.blockId);
  return (
    !!model &&
    (accepts(model, view.kind) ||
      (view.layout === 'dashboard' && model.flavour === 'affine:table'))
  );
}

export async function checkReferences(
  access: Access,
  refs: Reference[],
  componentSources?: Set<string>
) {
  const byPage = new Map<string, Reference[]>();
  for (const ref of refs) {
    const key = typeof ref.target === 'string' ? ref.target : '';
    const group = byPage.get(key) ?? [];
    group.push(ref);
    byPage.set(key, group);
  }
  if (byPage.size > 100)
    throw new McpError('Too many linked pages for one audit.', 'AUDIT_LIMIT');
  const findings: Finding[] = [];
  for (const [id, group] of byPage) {
    let missing = group;
    let inaccessible = false;
    try {
      if (id) {
        missing = await withPage(access, id, store =>
          group.filter(ref => !resolves(store, ref))
        );
        if (group.some(ref => ref.component)) componentSources?.add(id);
      }
    } catch (error) {
      if (!(error instanceof McpError) || error.code !== 'DOCUMENT_UNAVAILABLE')
        throw error;
      // A readable record in the trash is positive evidence. An absent
      // record on this device could just be private or still syncing.
      inaccessible = !(
        access.docs.list.doc$(id).value?.trash$.value &&
        (await access.guard.can('Doc_Read', id))
      );
      access.check();
    }
    for (const { blockId, rowId, columnId, view, component } of missing) {
      if (inaccessible || (!id && view?.source)) {
        findings.push({ ...inaccessibleSource(), blockId, rowId, columnId });
        continue;
      }
      findings.push({
        blockId,
        rowId,
        columnId,
        code: component
          ? 'BROKEN_COMPONENT'
          : view
            ? 'BROKEN_VIEW'
            : 'BROKEN_REFERENCE',
        severity: 'warning',
        message: component
          ? 'Linked group missing or unsupported.'
          : view
            ? 'Linked source unavailable.'
            : 'Referenced page or block unavailable.',
        evidence: {
          origin: component ? 'component' : (view?.kind ?? 'mention'),
        },
        action: 'Check the original link and access before replacing it.',
      });
    }
  }
  return findings;
}

function scopeOf(args: Args<'audit_document'>) {
  const scope =
    args.scope ??
    (args.docId ? 'document' : args.folderId ? 'folder' : undefined);
  if (
    !scope ||
    (scope === 'document') !== !!args.docId ||
    (scope === 'folder') !== !!args.folderId ||
    (!args.docId && args.expectedRevision)
  )
    throw new McpError(
      'Provide docId, folderId or explicit scope:workspace. Only a single page accepts expectedRevision.',
      'INVALID_SCOPE'
    );
  return scope;
}

export async function auditScope(access: Access, args: Args<'audit_document'>) {
  const scope = scopeOf(args);
  const rules = new AuditRules(args.duplicates);
  const ids = await candidates(access, args);
  const pages = new Map<string, { title: string; revision: string }>();
  const entries: { docId: string; finding: Finding }[] = [];
  const started = Date.now();
  function checkBudget() {
    access.check();
    // Cross-page duplicates require the whole scope. Never report a partial
    // scan as clean, or split a comparison group at a pagination boundary.
    if (
      pages.size > 200 ||
      entries.length > 10000 ||
      Date.now() - started > 12000
    )
      throw new McpError(
        'Narrow the audit to a folder, tag or document.',
        'AUDIT_LIMIT'
      );
  }
  const componentSources = new Set<string>();
  for (const docId of ids) {
    checkBudget();
    try {
      const data = await readWithLinks(access, docId, (store, title) => {
        const local = auditDocument(store);
        const map = store.spaceDoc.share.has(spreadsheetKey)
          ? spreadsheetMap(store.spaceDoc)
          : undefined;
        return {
          title: title.slice(0, 500),
          revision: local.revision,
          refs: references(store),
          findings: [...local.findings, ...rules.inspect(store, map)],
        };
      });
      const broken = await checkReferences(access, data.refs, componentSources);
      pages.set(docId, { title: data.title, revision: data.revision });
      for (const finding of [...data.findings, ...broken])
        entries.push({ docId, finding });
    } catch (error) {
      if (
        args.docId ||
        !(error instanceof McpError) ||
        error.code !== 'DOCUMENT_UNAVAILABLE'
      )
        throw error;
    }
  }
  for (const edge of rules.cycles()) {
    entries.push({
      docId: edge.docId,
      finding: {
        code: 'RANGE_CYCLE',
        severity: 'error',
        range: edge.range,
        evidence: { sourceRange: edge.sourceRange },
        message: 'Linked range cycle at ' + edge.range,
        action: 'Use an original range outside the cycle.',
      },
    });
  }
  checkBudget();
  await verifyRead(access, new Set([...pages.keys(), ...componentSources]));
  const { offset = 0, limit = 200 } = args;
  const findings = entries
    .slice(offset, offset + limit)
    .map(({ docId, finding }) => ({
      ...location(access, docId),
      ...pages.get(docId),
      ...finding,
      type: finding.code,
      evidence: finding.evidence ?? { detail: finding.message },
      suggestion: finding.action,
    }));
  const next = offset + findings.length;
  return {
    scope,
    scanned: pages.size,
    checked: rules.checked,
    revision: args.docId ? pages.get(args.docId)?.revision : undefined,
    findings,
    issues: findings.map(f => f.message),
    total: entries.length,
    nextOffset: next < entries.length ? next : null,
  };
}
