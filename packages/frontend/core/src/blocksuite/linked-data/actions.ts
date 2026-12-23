import { z } from 'zod';

export const actionKinds = [
  'pageAction',
  'insertAction',
  'rowAction',
  'statusAction',
] as const;
export const maxActions = 8;
const id = z.string().min(1).max(256);
const title = z.string().trim().min(1).max(200);
const body = z
  .string()
  .max(6000)
  .refine(s => s.split('\n').length <= 100);

// Buttons are shared document content. Parse a small allow-list of operations
// rather than trusting a TypeScript cast or executing commands from a note.
const actionSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('pageAction'), title, body }),
  z.object({
    kind: z.literal('insertAction'),
    body: body.refine(s => !!s.trim()),
  }),
  z.object({ kind: z.literal('rowAction'), database: id, title }),
  z.object({
    kind: z.literal('statusAction'),
    database: id,
    row: id.nullable(),
    column: id,
    value: id,
  }),
]);

export const buttonSchema = z.object({
  name: z.string().trim().min(1).max(80),
  color: z.enum(['blue', 'teal', 'purple', 'orange']),
  actions: z.array(actionSchema).min(1).max(maxActions),
});
export type ButtonConfig = z.infer<typeof buttonSchema>;
export type Action = ButtonConfig['actions'][number];
export type Variables = { date: string; time: string; page: string };

export function expand(input: string, vars: Variables) {
  // One pass keeps a page name containing a template token literal.
  return input.replace(
    /\{\{(date|time|page)\}\}/g,
    (_, key: keyof Variables) => vars[key]
  );
}

export function resolveActions(
  config: ButtonConfig,
  vars: Variables
): Action[] {
  const result = config.actions.map(action => {
    switch (action.kind) {
      case 'pageAction':
        return {
          ...action,
          title: expand(action.title, vars),
          body: expand(action.body, vars),
        };
      case 'insertAction':
        return { ...action, body: expand(action.body, vars) };
      case 'rowAction':
        return { ...action, title: expand(action.title, vars) };
      default:
        return action;
    }
  });
  // Expansion can also produce an empty title or an oversized note.
  return buttonSchema.parse({ ...config, actions: result }).actions;
}

export function templateLines(body: string) {
  return body.split(/\r?\n/).map(line => {
    if (line.startsWith('- [ ] '))
      return { type: 'todo' as const, text: line.slice(6) };
    if (line.startsWith('## '))
      return { type: 'h2' as const, text: line.slice(3) };
    return { type: 'text' as const, text: line };
  });
}

export function hasNewRow(actions: Action[], index: number, database: string) {
  return actions
    .slice(0, index)
    .some(a => a.kind === 'rowAction' && a.database === database);
}
