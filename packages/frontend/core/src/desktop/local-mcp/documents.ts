import { hasSpreadsheetCells } from '@affine/core/components/spreadsheet/model';
import {
  spreadsheetKey,
  spreadsheetMap,
} from '@affine/core/modules/doc/spreadsheet-storage';
import type { LocalMcpCall } from '@affine/electron-api';
import { SHAPE_PRESETS } from '@blocksuite/affine/model';
import { type Store, Text } from '@blocksuite/affine/store';

import {
  type Access,
  assertReadableNow,
  assertVisible,
  McpError,
  withPage,
} from './access';
import { batchDocuments } from './batch-documents';
import { editNote, walk } from './blocks';
import { canvasTool } from './canvas';
import { exportCanvasComponent, parseDrawioCanvas } from './canvas-component';
import {
  chartTool,
  deleteSharedChart,
  exportChart,
  referenceAcrossPages,
} from './charts';
import {
  buttonTool,
  configureButton,
  databaseTool,
  linkedView,
  linkRows,
} from './data';
import { fileTool } from './files';
import { folderTool } from './folders';
import { findLinks, organize } from './organization';
import { revisionOf } from './revision';
import { readWithLinks } from './scope';
import { searchData, searchDocuments } from './search';
import { batchSpreadsheet } from './sheet-batch';
import { rowsTool, shiftSheet } from './sheet-operations';
import { sheetTool } from './sheets';
import { auditScope } from './workspace-audit';
export { type Access, McpError } from './access';
// Only traverse blocks in this page. Never follow synced links or open
// attachments and embedded pages using the source document's permissions.
function pageText(store: Store) {
  return walk(store)
    .map(block => block.text?.toString())
    .filter(Boolean)
    .join('\n');
}

async function list(access: Access, offset = 0) {
  const { docs, guard } = access;
  const ids = docs.list.nonTrashDocsIds$.value;
  const started = Date.now();
  let next = offset;
  const results = [];
  while (
    next < ids.length &&
    results.length < 30 &&
    Date.now() - started < 12000
  ) {
    const docId = ids[next++];
    access.check();
    if (!(await guard.can('Doc_Read', docId))) continue;
    access.check();
    if (!docs.list.nonTrashDocsIds$.value.includes(docId)) continue;
    const doc = docs.list.doc$(docId).value;
    results.push({
      docId,
      title: doc?.title$.value.slice(0, 500) ?? '',
      template: !!doc?.getProperties()?.isTemplate,
    });
  }
  // Permission checks for later entries may have yielded to a revocation
  // event for an earlier title. Use the same live policy as linked sources.
  access.check();
  const visible = new Set(docs.list.nonTrashDocsIds$.value);
  return {
    results: results.filter(
      doc =>
        visible.has(doc.docId) &&
        guard.can$('Doc_Read', doc.docId).value === true
    ),
    scanned: next - offset,
    hasMore: next < ids.length,
    nextOffset: next < ids.length ? next : null,
  };
}

export async function executeTool(access: Access, call: LocalMcpCall) {
  const capture = new Set([
    'batch_blocks',
    'edit_block',
    'format_block',
    'move_block',
    'insert_page_mention',
    'add_blocks',
    'add_columns',
    'delete_block',
    'append_to_document',
    'write_cells',
    'batch_spreadsheet',
    'reference_chart',
    'import_csv',
    'import_xlsx',
    'insert_sheet_axis',
    'delete_sheet_axis',
    'sort_range',
    'create_chart',
    'update_chart',
    'delete_chart',
    'create_view',
    'update_view',
    'create_database',
    'update_database_cell',
    'add_database_column',
    'add_database_option',
    'add_database_row',
    'delete_database_column',
    'delete_database_row',
    'rename_database_column',
    'link_database_rows',
    'create_button',
    'update_button',
    'draw_path',
    'move_canvas_element',
    'add_canvas_element',
    'connect_elements',
    'update_connector',
    'batch_canvas',
    'bind_canvas_label',
    'layout_canvas',
    'delete_canvas_element',
    'style_canvas_element',
    'group_canvas',
    'ungroup_canvas',
    'align_canvas',
  ]).has(call.name);
  const target: Access['target'] =
    'docId' in call.args && call.args.docId
      ? {
          docId: call.args.docId,
          expectedRevision:
            'expectedRevision' in call.args
              ? call.args.expectedRevision
              : undefined,
        }
      : undefined;
  const result = await dispatch(
    {
      ...access,
      target,
      readSources: new Set<string>(),
      ...(capture ? { capture: call } : {}),
    },
    call
  );
  if (!access.session || !result || typeof result !== 'object') return result;
  const page = 'items' in result ? { results: result.items } : {};
  const paged =
    'nextOffset' in result ? { hasMore: result.nextOffset !== null } : {};
  return {
    ...(target ? { docId: target.docId, revision: target.revision } : {}),
    ...(target?.changeId ? { changeId: target.changeId } : {}),
    ...result,
    ...page,
    ...paged,
  };
}
async function dispatch(access: Access, call: LocalMcpCall) {
  const { docs, guard, session } = access;
  access.check();
  switch (call.name) {
    case 'list_canvas_group_members':
      return (await import('./group-member')).listCanvasGroupMembers(
        access,
        call.args
      );
    case 'change_canvas_group_member':
      return (await import('./group-member')).changeCanvasGroupMember(
        access,
        call.args
      );
    case 'inspect_canvas_group_linked_cell':
      return (await import('./group-member')).inspectCanvasGroupLinkedCell(
        access,
        call.args
      );
    case 'change_canvas_group_linked_cell':
      return (await import('./group-member')).changeCanvasGroupLinkedCell(
        access,
        call.args
      );
    case 'inspect_canvas_group':
      return (await import('./group-instance')).inspectCanvasGroup(
        access,
        call.args
      );
    case 'inspect_canvas_group_instance':
      return (await import('./group-instance')).inspectCanvasGroupInstance(
        access,
        call.args
      );
    case 'place_canvas_group_instance':
      return (await import('./group-instance')).placeCanvasGroupInstance(
        access,
        call.args
      );
    case 'inspect_native_source_lock':
      return (await import('./native-source-lock')).inspectNativeSourceLock(
        access,
        call.args
      );
    case 'change_native_source_lock':
      return (await import('./native-source-lock')).changeNativeSourceLock(
        access,
        call.args
      );
    case 'list_native_source_locks':
      return (await import('./native-source-lock')).listNativeSourceLocks(
        access,
        call.args
      );
    case 'inspect_pinned_database_cell':
      return (await import('./pinned-database-cell')).inspectPinnedDatabaseCell(
        access,
        call.args
      );
    case 'change_pinned_database_cell':
      return (await import('./pinned-database-cell')).changePinnedDatabaseCell(
        access,
        call.args
      );
    case 'inspect_todo_representation':
      return (await import('./todo-representation')).inspectTodoRepresentation(
        access,
        call.args
      );
    case 'change_todo_representation':
      return (await import('./todo-representation')).changeTodoRepresentation(
        access,
        call.args
      );
    case 'list_todo_authorities':
      return (await import('./todo-representation')).listTodoAuthorities(
        access,
        call.args
      );
    case 'recover_todo_authority':
      return (await import('./todo-representation')).recoverTodoAuthority(
        access,
        call.args
      );
    case 'inspect_database_representation':
      return (
        await import('./database-representation')
      ).inspectDatabaseRepresentation(access, call.args);
    case 'change_database_representation':
      return (
        await import('./database-representation')
      ).changeDatabaseRepresentation(access, call.args);
    case 'list_database_authorities':
      return (
        await import('./database-representation')
      ).listDatabaseAuthorities(access, call.args);
    case 'recover_database_authority':
      return (
        await import('./database-representation')
      ).recoverDatabaseAuthority(access, call.args);
    case 'bind_shape_property':
      return (await import('./connector-style-binding')).bindShapeProperty(
        access,
        call.args
      );
    case 'bind_connector_property':
      return (await import('./connector-style-binding')).bindConnectorProperty(
        access,
        call.args
      );
    case 'bind_canvas_label':
      return (await import('./shape-binding')).bindCanvasLabel(
        access,
        call.args
      );
    case 'list_canvas_presets': {
      const q = call.args.query?.toLowerCase() ?? '';
      return {
        results: SHAPE_PRESETS.filter(p =>
          [p.id, p.label, p.category].some(v => v.toLowerCase().includes(q))
        ),
      };
    }
    case 'parse_drawio_canvas':
      return parseDrawioCanvas(call.args);
    case 'export_canvas_component':
      return withPage(access, call.args.docId, store =>
        exportCanvasComponent(store, call.args)
      );

    case 'workspace_status':
      return {
        workspace: await access.services?.status?.(),
        permissions: { read: true, ...access.grants?.() },
      };
    case 'discover_tools':
      throw new McpError('Use the local MCP transport for discovery.');
    case 'list_history':
      return { results: session?.entries ?? [] };
    case 'list_document_changes':
      return (await import('./document-changes')).listDocumentChanges(
        access,
        call.args
      );
    case 'create_report_template':
      return (await import('./report-template')).createReportTemplate(
        access,
        call.args
      );
    case 'inspect_cell_representation':
      return (await import('./cell-representation')).inspectCellRepresentation(
        access,
        call.args
      );
    case 'change_cell_representation':
      return (await import('./cell-representation')).changeCellRepresentation(
        access,
        call
      );
    case 'batch_documents':
      return batchDocuments(access, call);
    case 'undo_change': {
      const { docId, changeId } = call.args;
      const group = session?.group(docId, changeId);
      if (group) return group.undo(access, changeId);
      return withPage(
        access,
        docId,
        store => {
          const grants = access.grants?.();
          if (!session || !grants?.create || !grants.edit || !grants.delete)
            throw new McpError('Undo requires all write permissions.');
          return session.undo(store, changeId);
        },
        true
      );
    }
    case 'list_schedules':
      return { results: session?.schedules() ?? [] };
    case 'cancel_schedule':
      return { canceled: session?.cancel(call.args.scheduleId) };
    case 'run_button':
    case 'schedule_button':
      return buttonTool(access, call);
    case 'list_organization':
    case 'delete_tag':
    case 'delete_collection':
    case 'create_tag':
    case 'rename_tag':
    case 'create_collection':
    case 'rename_collection':
    case 'set_favorite':
    case 'set_tag':
    case 'set_collection':
      return organize(access, call);
    case 'find_links':
      return findLinks(access, call.args);
    case 'link_database_rows':
      return linkRows(access, call.args);
    case 'get_sharing':
    case 'set_sharing':
    case 'list_comments':
    case 'resolve_comment':
    case 'add_comment':
      return (await import('./collaboration')).collaborate(access, call);
    case 'import_document':
    case 'export_document':
    case 'import_xlsx':
    case 'export_xlsx': {
      const { exchange } = await import('./exchange');
      return readWithLinks(
        access,
        call.args.docId,
        store => exchange(access, store, call),
        call.name === 'import_document' || call.name === 'import_xlsx'
      );
    }
    case 'filter_range':
    case 'sort_range':
      return readWithLinks(
        access,
        call.args.docId,
        store => rowsTool(store, call),
        call.name === 'sort_range'
      );
    case 'insert_sheet_axis':
    case 'delete_sheet_axis':
      return withPage(
        access,
        call.args.docId,
        store => shiftSheet(store, call),
        true
      );
    case 'audit_document':
      return auditScope(access, call.args);
    case 'batch_spreadsheet':
      return batchSpreadsheet(access, call.args);
    case 'export_chart':
      return readWithLinks(access, call.args.docId, store =>
        exportChart(store, call.args)
      );
    case 'list_documents':
      return list(access, call.args.offset);
    case 'search_data':
      return searchData(access, call.args);
    case 'doc_search':
      return searchDocuments(access, call.args);
    case 'read_document': {
      const { docId, offset = 0 } = call.args;
      return withPage(access, docId, (store, title) => {
        const body = pageText(store);
        const text = body.slice(offset, offset + 16000);
        const next = offset + text.length;
        return {
          docId,
          title,
          text,
          nextOffset: next < body.length ? next : null,
          hasSheet: hasSpreadsheetCells(store),
        };
      });
    }
    case 'create_document': {
      access.check(true);
      if (!(await guard.can('Workspace_CreateDoc')))
        throw new McpError('Cannot create a document here.');
      access.check(true);
      const { title, text } = call.args;
      const record = docs.createDoc({
        title,
        primaryMode: call.args.mode ?? 'page',
        isTemplate: call.args.template,
        docProps: { paragraph: { text: new Text(text) } },
      });
      return withPage(access, record.id, store => ({
        docId: record.id,
        title,
        revision: revisionOf(store.spaceDoc),
      }));
    }
    case 'append_to_document': {
      access.check(true);
      const { docId, text } = call.args;
      return withPage(
        access,
        docId,
        store => {
          const note = store.root?.children.find(
            n => n.flavour === 'affine:note'
          );
          if (!note) throw new McpError('No page note to append to.');
          store.captureSync();
          const blockId = store.addBlock(
            'affine:paragraph',
            { text: new Text(text) },
            note
          );
          store.captureSync();
          return { docId, blockId };
        },
        true
      );
    }
    case 'trash_document':
    case 'restore_document': {
      const record = docs.list.doc$(call.args.docId).value;
      const trash = call.name === 'trash_document';
      if (
        !record ||
        record.trash$.value === trash ||
        !(await guard.can(trash ? 'Doc_Trash' : 'Doc_Restore', record.id))
      )
        throw new McpError('Document unavailable or permission denied.');
      if (
        call.name === 'trash_document' &&
        record.title$.value !== call.args.expectedTitle
      )
        throw new McpError('Title changed. Read the document again.');
      access.check(true);
      if (trash)
        await withPage(access, record.id, store => {
          if (
            store.spaceDoc.share.has(spreadsheetKey) &&
            [...spreadsheetMap(store.spaceDoc).keys()].some(key =>
              key.startsWith('chart-protected:')
            )
          )
            throw new McpError(
              'This document owns shared chart definitions. Remove the references first.',
              'IN_USE'
            );
        });
      access.check(true);
      if (
        docs.list.doc$(record.id).value !== record ||
        record.trash$.value === trash ||
        guard.can$(trash ? 'Doc_Trash' : 'Doc_Restore', record.id).value !==
          true ||
        (call.name === 'trash_document' &&
          record.title$.value !== call.args.expectedTitle)
      )
        throw new McpError(
          'Document unavailable or permission changed.',
          'FORBIDDEN'
        );
      if (trash) assertReadableNow(access, record.id);
      if (trash) await record.moveToTrash();
      else await record.restoreFromTrash();
      return { docId: record.id, trashed: trash };
    }
    case 'use_template': {
      const id = call.args.docId;
      if (
        !docs.list.doc$(id).value?.getProperties()?.isTemplate ||
        !(await guard.can('Workspace_CreateDoc'))
      )
        throw new McpError('Template unavailable.');
      return withPage(access, id, async () => {
        access.check(true);
        assertReadableNow(access, id);
        if (
          !docs.list.doc$(id).value?.getProperties()?.isTemplate ||
          guard.can$('Workspace_CreateDoc').value !== true
        )
          throw new McpError('Template unavailable.', 'FORBIDDEN');
        return { docId: await docs.duplicateFromTemplate(id) };
      });
    }
    case 'rename_document': {
      const { docId, expectedTitle, title } = call.args;
      return withPage(
        access,
        docId,
        (_, before) => {
          if (before !== expectedTitle)
            throw new McpError('Title changed. Read the document again.');
          const ref = docs.open(docId);
          try {
            ref.doc.changeDocTitle(title);
          } finally {
            ref.release();
          }
          return { docId, title };
        },
        true
      );
    }
    case 'list_folder':
    case 'create_folder':
    case 'link_document':
    case 'rename_folder':
    case 'move_folder_item':
    case 'remove_folder_item':
      return folderTool(access, call);
    case 'create_view':
    case 'update_view':
      return linkedView(access, call);
    case 'read_spreadsheet':
    case 'write_cells':
    case 'import_csv':
    case 'export_csv':
      return readWithLinks(
        access,
        call.args.docId,
        store => sheetTool(store, call),
        call.name === 'write_cells' || call.name === 'import_csv'
      );
    case 'list_chart_sources':
    case 'delete_chart':
    case 'list_charts':
    case 'create_chart':
    case 'update_chart':
    case 'reference_chart':
      if (call.name === 'delete_chart') return deleteSharedChart(access, call);
      if (
        call.name === 'reference_chart' &&
        call.args.sourceDocId &&
        call.args.sourceDocId !== call.args.docId
      )
        return referenceAcrossPages(access, call.args, call.args.sourceDocId);
      if (
        call.name === 'reference_chart' &&
        !call.args.chartId.startsWith('chart:') &&
        !access.grants?.().edit
      )
        throw new McpError('Referencing an inline chart requires edit access.');
      if (
        (call.name === 'create_chart' || call.name === 'update_chart') &&
        call.args.source.kind === 'sheet' &&
        call.args.source.sourceDocId
      ) {
        const id = call.args.source.sourceDocId;
        assertVisible(access, id);
        if (!(await guard.can('Doc_Read', id)))
          throw new McpError('Document unavailable.');
        assertVisible(access, id);
      }
      return readWithLinks(
        access,
        call.args.docId,
        store => {
          if (
            (call.name === 'create_chart' || call.name === 'update_chart') &&
            call.args.source.kind === 'sheet' &&
            call.args.source.sourceDocId
          )
            assertReadableNow(access, call.args.source.sourceDocId);
          return chartTool(store, call);
        },
        call.name !== 'list_charts' && call.name !== 'list_chart_sources'
      );
    case 'export_canvas':
      return readWithLinks(access, call.args.docId, store =>
        import('./canvas-export').then(({ exportCanvas }) =>
          exportCanvas(access, store, call.args)
        )
      );
    case 'list_canvas':
      return readWithLinks(access, call.args.docId, store =>
        canvasTool(store, call)
      );
    case 'batch_canvas':
    case 'layout_canvas':
    case 'update_connector':
    case 'group_canvas':
    case 'ungroup_canvas':
    case 'align_canvas':
    case 'style_canvas_element':
    case 'add_canvas_element':
    case 'connect_elements':
    case 'draw_path':
    case 'move_canvas_element':
    case 'delete_canvas_element':
      return withPage(
        access,
        call.args.docId,
        store => canvasTool(store, call),
        true
      );
    case 'insert_page_mention': {
      const { docId, targetDocId } = call.args;
      assertVisible(access, targetDocId);
      if (!(await guard.can('Doc_Read', targetDocId)))
        throw new McpError('Document unavailable.');
      return withPage(
        access,
        docId,
        store => {
          assertReadableNow(access, targetDocId);
          return editNote(store, call);
        },
        true
      );
    }
    case 'batch_blocks':
    case 'move_block':
    case 'format_block':
    case 'list_blocks':
    case 'add_blocks':
    case 'add_columns':
    case 'edit_block':
    case 'delete_block':
      return withPage(
        access,
        call.args.docId,
        store => editNote(store, call),
        call.name !== 'list_blocks'
      );
    case 'rename_database_column':
    case 'delete_database_column':
    case 'add_database_option':
    case 'create_database':
    case 'read_database':
    case 'add_database_column':
    case 'add_database_row':
    case 'update_database_cell':
    case 'delete_database_row':
      return withPage(
        access,
        call.args.docId,
        store => databaseTool(store, call),
        call.name !== 'read_database'
      );
    case 'create_button':
    case 'update_button':
      return withPage(
        access,
        call.args.docId,
        store => configureButton(store, call),
        true
      );
    case 'list_attachments':
    case 'read_attachment':
    case 'attach_file':
      return withPage(
        access,
        call.args.docId,
        store => fileTool(access, store, call),
        call.name === 'attach_file'
      );
    default:
      return call satisfies never;
  }
}
