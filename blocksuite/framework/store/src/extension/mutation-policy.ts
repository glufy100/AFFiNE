import { createIdentifier } from '@blocksuite/global/di';

import type { Store } from '../model/store';

export type StoreMutation =
  | { kind: 'add'; parentId?: string; children: readonly string[] }
  | {
      kind: 'update';
      blockId: string;
      properties?: readonly string[];
      children?: readonly string[];
    }
  | { kind: 'delete'; blockId: string }
  | { kind: 'move'; blocks: readonly string[]; parentId: string }
  | { kind: 'canvas-delete'; elementIds: readonly string[] }
  | { kind: 'history' }
  | { kind: 'restore' };

/**
 * Optional application mutation constraints. This is not a permissions
 * system or a CRDT filter: it applies to local Store operations before
 * mutation. Extensions can protect data without depending on the editor.
 */
export interface StoreMutationPolicy {
  check(store: Store, mutation: StoreMutation): string | undefined;
}

export const StoreMutationPolicyIdentifier =
  createIdentifier<StoreMutationPolicy>('StoreMutationPolicy');
