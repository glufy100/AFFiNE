import { createIdentifier } from '@blocksuite/global/di';
import type { Doc, Text } from 'yjs';

import type { Store } from '../model/store';

export interface TextMutationPolicy {
  check(store: Store, text: Text): string | undefined;
}

export const TextMutationPolicyIdentifier =
  createIdentifier<TextMutationPolicy>('TextMutationPolicy');

const policies = new WeakMap<Doc, Set<(text: Text) => string | undefined>>();

export function registerTextMutationPolicies(store: Store) {
  const configured = store.provider.getAll(TextMutationPolicyIdentifier);
  const doc = store.spaceDoc;
  const registered = policies.get(doc) ?? new Set();
  policies.set(doc, registered);
  const check = (text: Text) => {
    for (const policy of configured.values()) {
      const reason = policy.check(store, text);
      if (reason) return reason;
    }
    return undefined;
  };
  registered.add(check);
  return () => registered.delete(check);
}

export function checkTextMutation(text: Text | undefined): string | undefined {
  if (!text?.doc) return;
  for (const check of policies.get(text.doc) ?? []) {
    const reason = check(text);
    if (reason) return reason;
  }
  return undefined;
}

export function assertTextMutationAllowed(text: Text) {
  const reason = checkTextMutation(text);
  if (reason) throw new Error(reason);
}
