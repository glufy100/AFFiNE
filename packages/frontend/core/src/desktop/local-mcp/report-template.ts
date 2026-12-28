import { spreadsheetMap } from '@affine/core/modules/doc/spreadsheet-storage';
import { Text } from '@blocksuite/affine/store';

import { type Access, type Args, McpError } from './access';
import { editNote } from './blocks';
import { batchCanvas } from './canvas';
import { revisionOf } from './revision';
import { sheetTool } from './sheets';

type Report = Args<'create_report_template'>;
type Line = Args<'add_blocks'>['blocks'][number];
type CanvasOperation = Args<'batch_canvas'>['operations'][number];
type Cell = Args<'write_cells'>['cells'][number];

// These are editable placeholders, never purported measurements or network
// configuration. A caller's topology is validated before creating anything.
export function reportPlan(args: Report) {
  const fr = args.locale !== 'en';
  const t = (french: string, english: string) => (fr ? french : english);
  const sections: Array<[string, string]> = [
    [
      t('Objectifs', 'Objectives'),
      args.objective ||
        t(
          'À compléter : objectif du TP et compétences.',
          'Complete: lab objective and skills.'
        ),
    ],
    [
      t('Topologie et plan d’adressage', 'Topology and addressing plan'),
      t(
        'Consulter et modifier le schéma dans Endless et le plan dans Tableur.',
        'Review and edit the diagram in Edgeless and address plan in Spreadsheet.'
      ),
    ],
    [
      t('Configuration', 'Configuration'),
      t(
        'À compléter : interfaces, VLAN, routage et commandes réellement utilisées.',
        'Complete: interfaces, VLANs, routes and actual commands.'
      ),
    ],
    [
      t('Tests et validations', 'Tests and verification'),
      t(
        'À compléter : commandes, résultats observés et captures. Distinguer les résultats attendus des mesures.',
        'Complete: commands, observed results and screenshots. Distinguish expectations from measurements.'
      ),
    ],
    [
      t('Conclusion', 'Conclusion'),
      t(
        'À compléter : difficultés, corrections et limites.',
        'Complete: issues, corrections and limitations.'
      ),
    ],
  ];
  const blocks: Line[] = sections.flatMap(([heading, text]) => [
    { kind: 'h2', text: heading },
    { kind: 'text', text },
  ]);
  const equipment = args.equipment ?? [
    {
      key: 'a',
      name: t('Équipement A — à renseigner', 'Device A — to specify'),
    },
    {
      key: 'b',
      name: t('Équipement B — à renseigner', 'Device B — to specify'),
    },
  ];
  const keys = new Map(
    equipment.map((item, index) => [item.key, 'device-' + index])
  );
  if (keys.size !== equipment.length)
    throw new McpError('Equipment keys must be unique.', 'INVALID_ARGUMENT');
  const connections = args.links ?? [];
  const links = new Set<string>();
  const canvas: CanvasOperation[] = equipment.map((item, i) => ({
    kind: 'shape',
    key: 'device-' + i,
    shape: 'rect',
    bounds: {
      x: 700 + (i % 3) * 270,
      y: Math.floor(i / 3) * 160,
      width: 210,
      height: 95,
    },
    text: item.name,
    fill: '#DBEAFE',
    stroke: '#2563EB',
    fontSize: 16,
  }));
  for (const [i, link] of connections.entries()) {
    const from = keys.get(link.from);
    const to = keys.get(link.to);
    const signature = [from, to, link.label ?? ''].join('|');
    if (!from || !to || from === to || links.has(signature))
      throw new McpError(
        'Invalid or duplicate network connection.',
        'INVALID_ARGUMENT'
      );
    links.add(signature);
    canvas.push({
      kind: 'connector',
      key: 'link-' + i,
      from,
      to,
      mode: 'orthogonal',
      arrows: 'none',
      label: link.label,
    });
  }

  const headers = [
    t('Équipement', 'Device'),
    t('Adresse / préfixe', 'Address / prefix'),
    t('Réseau / VLAN', 'Network / VLAN'),
    t('Rôle', 'Role'),
  ];
  const rows = [
    headers,
    ...equipment.map(item => [
      item.name,
      'address' in item ? (item.address ?? '') : '',
      'network' in item ? (item.network ?? '') : '',
      'role' in item ? (item.role ?? '') : '',
    ]),
  ];
  const literal = (value: string) =>
    /^[=']/.test(value) ? "'" + value : value;
  const cells: Cell[] = rows.flatMap((row, r) =>
    row.map((value, c) => ({
      cell: String.fromCharCode(65 + c) + (r + 1),
      value: literal(value),
      ...(r === 0 ? { bold: true, background: '#DBEAFE' } : {}),
    }))
  );
  return {
    title: args.title,
    asTemplate: args.asTemplate !== false,
    blocks,
    cells,
    canvas,
    bindings: equipment.map((_, i) => ({
      shapeKey: 'device-' + i,
      cell: 'A' + (i + 2),
    })),
  };
}

async function planToken(plan: ReturnType<typeof reportPlan>) {
  const bytes = new TextEncoder().encode(JSON.stringify(plan));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), value =>
    value.toString(16).padStart(2, '0')
  ).join('');
}

export async function createReportTemplate(access: Access, args: Report) {
  const plan = reportPlan(args);
  const expectedPlan = await planToken(plan);
  const check = () => {
    access.check(true);
    const grants = access.grants?.();
    if (
      !grants?.create ||
      !grants.edit ||
      access.guard.can$('Workspace_CreateDoc').value !== true
    )
      throw new McpError(
        'Creation and edit permissions required.',
        'FORBIDDEN'
      );
  };
  if (!(await access.guard.can('Workspace_CreateDoc')))
    throw new McpError('Cannot create a document here.', 'FORBIDDEN');
  check();
  if (args.preview !== false) return { preview: true, expectedPlan, ...plan };
  if (args.expectedPlan !== expectedPlan)
    throw new McpError(
      'Review the current preview before creating this report.',
      'REVISION_CONFLICT'
    );

  // Build in the native createDoc initialization callback, before exposing a
  // DocCreated event. No pre-existing page is modified or removed.
  let revision: string | undefined;
  let created = false;
  const record = access.docs.createDoc({
    title: plan.title,
    primaryMode: 'page',
    isTemplate: plan.asTemplate,
    docProps: {
      paragraph: { text: new Text(plan.blocks[0].text), type: 'h2' },
      onStoreLoad(store, { noteId }) {
        // A renderer/store failure can happen after creating the page. Never
        // retry creation silently or hide the resulting page from the caller.
        try {
          const docId = store.id;
          check();
          editNote(store, {
            name: 'add_blocks',
            args: {
              docId,
              parentId: noteId,
              blocks: plan.blocks.slice(1),
            },
          });
          sheetTool(store, {
            name: 'write_cells',
            args: { docId, cells: plan.cells },
          });
          if (plan.canvas.length) {
            const canvas = {
              docId,
              operations: plan.canvas,
              expectedRevision: revisionOf(store.spaceDoc),
            };
            batchCanvas(store, { ...canvas, preview: true });
            const createdCanvas = batchCanvas(store, {
              ...canvas,
              preview: false,
            });
            // The name cell is the shared value, not an independent copy. A
            // template duplicate retargets these self-links to its own sheet.
            const map = spreadsheetMap(store.spaceDoc);
            store.spaceDoc.transact(() => {
              for (const binding of plan.bindings) {
                const element = createdCanvas.results.find(
                  item => item.kind === 'shape' && item.key === binding.shapeKey
                );
                if (!element?.elementId)
                  throw new McpError(
                    'Missing generated equipment.',
                    'PARTIAL_COMMIT'
                  );
                map.set(
                  'shape-label:' + element.elementId,
                  JSON.stringify({ sourceDocId: docId, cell: binding.cell })
                );
              }
            });
          }
          revision = revisionOf(store.spaceDoc);
          created = true;
        } catch {
          // The page may now be incomplete; report its ID after creation.
        }
      },
    },
  });
  access.check(true);
  if (!created)
    throw new McpError(
      'Report initialization did not finish. Inspect the created document before retrying.',
      'PARTIAL_COMMIT',
      { docId: record.id }
    );
  return {
    preview: false,
    docId: record.id,
    title: plan.title,
    template: plan.asTemplate,
    revision,
  };
}
