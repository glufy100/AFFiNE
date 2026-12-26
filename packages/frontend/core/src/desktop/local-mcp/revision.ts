import { type Doc, encodeSnapshot, snapshot } from 'yjs';

// Include deletions: a state vector alone does not advance for a delete.
// This is an optimistic concurrency token, never an authorization check.
const revisions = new WeakMap<Doc, string>();
export function revisionOf(doc: Doc) {
  const saved = revisions.get(doc);
  if (saved) return saved;
  const bytes = encodeSnapshot(snapshot(doc));
  let a = 0,
    b = 1;
  for (const byte of bytes) {
    a = Math.imul(a ^ byte, 16777619);
    b = Math.imul(b, 33) + byte;
  }
  const token = [bytes.length, a >>> 0, b >>> 0].join('-');
  revisions.set(doc, token);
  doc.once('update', () => revisions.delete(doc));
  return token;
}
