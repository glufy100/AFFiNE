import type { DocPermissionActions } from '@affine/core/modules/permissions/stores/guard';
import { ShareInfoService } from '@affine/core/modules/share-doc';
import { PublicDocMode } from '@affine/graphql';
import { type BlockSnapshot, Text } from '@blocksuite/affine/store';

import {
  type Access,
  assertReadableNow,
  assertVisible,
  type Call,
  McpError,
  withPage,
} from './access';

function commentText(node?: BlockSnapshot): string {
  if (!node) return '';
  const content = node.props.text as
    | { delta?: { insert?: unknown }[] }
    | undefined;
  return [
    content?.delta
      ?.map(op => (typeof op.insert === 'string' ? op.insert : ''))
      .join(''),
    ...node.children.map(commentText),
  ]
    .filter(Boolean)
    .join('\n')
    .slice(0, 8000);
}

function confirmInApp(access: Access, docId: string, message: string) {
  access.check(true);
  if (!document.hasFocus() || !window.confirm('AFFiNE · MCP\n\n' + message))
    throw new McpError('Confirm in the active AFFiNE window to continue.');
  assertVisible(access, docId);
  access.check(true);
}

export async function collaborate(
  access: Access,
  call: Call<
    | 'list_comments'
    | 'add_comment'
    | 'resolve_comment'
    | 'get_sharing'
    | 'set_sharing'
  >
) {
  const { services, guard } = access;
  if (!services?.synced)
    throw new McpError('This action requires a synced workspace.');
  const { docId } = call.args;
  const assertPermission = (permission: DocPermissionActions) => {
    assertReadableNow(access, docId);
    if (guard.can$(permission, docId).value !== true)
      throw new McpError('Document permission changed.', 'FORBIDDEN');
  };
  const result = await withPage(access, docId, async (_, title) => {
    if (call.name === 'get_sharing' || call.name === 'set_sharing') {
      const ref = access.docs.open(docId);
      try {
        const share = ref.doc.scope.get(ShareInfoService).shareInfo;
        if (call.name === 'set_sharing') {
          const { expectedTitle, enabled, mode } = call.args;
          if (
            !(await guard.can(
              enabled ? 'Doc_Publish' : 'Doc_Unpublish',
              docId
            )) ||
            expectedTitle !== ref.doc.title$.value
          )
            throw new McpError('Title changed or insufficient rights.');
          const fr = navigator.language.startsWith('fr');
          const message = enabled
            ? fr
              ? 'Rendre cette page accessible à toute personne disposant du lien ?'
              : 'Make this page available to anyone with the link?'
            : fr
              ? 'Désactiver le lien public ?'
              : 'Disable the public link?';
          confirmInApp(access, docId, message + '\n' + title);
          assertPermission(enabled ? 'Doc_Publish' : 'Doc_Unpublish');
          if (expectedTitle !== ref.doc.title$.value)
            throw new McpError('Title changed.');
          if (enabled)
            await share.enableShare(
              mode === 'edgeless' ? PublicDocMode.Edgeless : PublicDocMode.Page
            );
          else await share.disableShare();
        } else await share.waitForRevalidation();
        if (share.error$.value)
          throw new McpError('Sharing status unavailable.');
        return {
          docId,
          public: !!share.isShared$.value,
          mode: share.sharedMode$.value,
        };
      } finally {
        ref.release();
      }
    }
    if (!(await guard.can('Doc_Comments_Read', docId)))
      throw new McpError('Comments unavailable.');
    const ref = services.comments.get(docId);
    try {
      const entity = ref.obj;
      if (call.name === 'add_comment') {
        if (!(await guard.can('Doc_Comments_Create', docId)))
          throw new McpError('Comments disabled.');
        const temp = await services.snapshots.createStore();
        if (!temp) throw new McpError('Comment editor unavailable.');
        try {
          const paragraph = temp.getModelsByFlavour(['affine:paragraph'])[0];
          temp.updateBlock(paragraph, { text: new Text(call.args.text) });
          const snapshot = services.snapshots.getSnapshot(temp);
          if (!snapshot) throw new McpError('Cannot prepare comment.');
          confirmInApp(
            access,
            docId,
            (navigator.language.startsWith('fr')
              ? 'Publier ce commentaire sur '
              : 'Post this comment on ') +
              title +
              ' ?\n\n' +
              call.args.text
          );
          assertPermission('Doc_Comments_Read');
          assertPermission('Doc_Comments_Create');
          return {
            commentId: await entity.postSnapshot({
              snapshot,
              mode: 'page',
              attachments: [],
            }),
          };
        } finally {
          temp.dispose();
        }
      }
      let page = await entity.fetchCommentPage(
        call.name === 'list_comments' ? call.args.after : undefined
      );
      if (call.name === 'list_comments')
        return {
          next: page.hasNextPage ? page.endCursor : null,
          comments: page.comments.map(c => ({
            id: c.id,
            resolved: c.resolved,
            text: commentText(c.content?.snapshot.blocks),
            replies: c.replies?.map(r => ({
              id: r.id,
              text: commentText(r.content?.snapshot.blocks),
            })),
          })),
        };
      const { commentId, resolved } = call.args;
      // A caller can resolve a comment from a later page. Check membership in
      // this document before sending any mutation to the server.
      const seen = new Set<string>();
      while (
        !page.comments.some(c => c.id === commentId) &&
        page.hasNextPage &&
        page.endCursor &&
        !seen.has(page.endCursor)
      ) {
        access.check(true);
        seen.add(page.endCursor);
        page = await entity.fetchCommentPage(page.endCursor);
      }
      const comment = page.comments.find(c => c.id === commentId);
      if (!comment || !(await guard.can('Doc_Comments_Moderate', docId)))
        throw new McpError('Comment unavailable or insufficient rights.');
      confirmInApp(
        access,
        docId,
        (navigator.language.startsWith('fr')
          ? resolved
            ? 'Résoudre'
            : 'Rouvrir'
          : resolved
            ? 'Resolve'
            : 'Reopen') +
          ' · ' +
          title +
          ' ?\n' +
          commentText(comment.content?.snapshot.blocks)
      );
      assertPermission('Doc_Comments_Read');
      assertPermission('Doc_Comments_Moderate');
      await entity.resolveComment(commentId, resolved);
      return { commentId, resolved };
    } finally {
      ref.release();
    }
  });
  if (call.name === 'list_comments') assertPermission('Doc_Comments_Read');
  return result;
}
