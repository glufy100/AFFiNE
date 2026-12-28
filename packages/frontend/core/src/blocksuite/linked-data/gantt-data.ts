// Dates are represented as integer UTC days, not milliseconds in a local
// timezone: adding a calendar day must remain correct through DST transitions.
const dayMs = 86_400_000;
export const maxTasks = 500;
export const maxDuration = 3650;
export const minScheduleDay = Date.parse('0001-01-01T00:00:00Z') / dayMs;
export const maxScheduleDay = Date.parse('9999-12-31T00:00:00Z') / dayMs;
function supportedDay(day: number) {
  return (
    Number.isInteger(day) && day >= minScheduleDay && day <= maxScheduleDay
  );
}

export function parseDay(value: string): number | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
  const ms = Date.parse(value + 'T00:00:00Z');
  if (!Number.isFinite(ms)) return;
  const day = ms / dayMs;
  return supportedDay(day) && formatDay(day) === value ? day : undefined;
}
export function formatDay(day: number) {
  return supportedDay(day)
    ? new Date(day * dayMs).toISOString().slice(0, 10)
    : '—';
}
export function todayDay() {
  const date = new Date();
  return (
    parseDay(
      [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, '0'),
        String(date.getDate()).padStart(2, '0'),
      ].join('-')
    ) ?? Math.floor(Date.now() / dayMs)
  );
}

export const scheduleFields = [
  'id',
  'title',
  'start',
  'duration',
  'dependencies',
  'progress',
  'deadline',
  'status',
] as const;
export type ScheduleField = (typeof scheduleFields)[number];
export type ScheduleFields = Partial<Record<ScheduleField, string>>;
export function databaseScheduleFieldCompatible(
  type: string,
  kind?: ScheduleField
) {
  if (!kind) return ['number', 'date', 'progress'].includes(type);
  if (kind === 'start' || kind === 'deadline') return type === 'date';
  if (kind === 'duration') return type === 'number';
  if (kind === 'progress') return type === 'number' || type === 'progress';
  return false;
}

export type ScheduleSource = {
  fields: { id: string; name: string }[];
  rows: { key: string; values: Map<string, string> }[];
  canWrite?: (row: string, field: string, kind?: ScheduleField) => boolean;
  fieldIdentity?: (row: string, field: string) => string | undefined;
  add?: (fields: ScheduleFields) => void | boolean | Promise<unknown>;
  authority?: (
    row: string,
    field: string,
    kind?: ScheduleField
  ) => { selected: boolean; editable: boolean } | undefined;
  toggleAuthority?: (
    row: string,
    field: string,
    kind?: ScheduleField
  ) => void | boolean | Promise<unknown>;
  write?: (
    row: string,
    field: string,
    before: string,
    value: string,
    kind?: ScheduleField
  ) => void | boolean | Promise<unknown>;
};
const aliases: Record<ScheduleField, string[]> = {
  id: ['id', 'task id', 'identifiant'],
  title: ['title', 'name', 'task', 'tache', 'titre', 'nom'],
  start: ['start', 'start date', 'debut', 'date de debut'],
  duration: ['duration', 'duration days', 'duree', 'duree jours'],
  dependencies: [
    'dependencies',
    'dependency',
    'dependances',
    'dependance',
    'predecessors',
    'predecesseurs',
  ],
  progress: ['progress', 'progression', 'avancement', 'completion'],
  deadline: ['deadline', 'due date', 'echeance', 'date limite'],
  status: ['status', 'statut', 'etat'],
};
const normalize = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
export function inferScheduleFields(source: ScheduleSource): ScheduleFields {
  const result: ScheduleFields = {};
  for (const key of scheduleFields) {
    const field = source.fields.find(field =>
      aliases[key].includes(normalize(field.name))
    );
    if (field) result[key] = field.id;
  }
  // A fallback title may use an unassigned column, never overwrite ID,
  // dates, durations or another semantic field just to change its display.
  result.title ??= source.fields.find(
    field => !Object.values(result).includes(field.id)
  )?.id;
  return result;
}
export function resolveScheduleFields(
  source: ScheduleSource,
  configured?: ScheduleFields | null
): ScheduleFields {
  const fields = configured ?? inferScheduleFields(source);
  const valid = new Set(source.fields.map(field => field.id));
  const used = new Set<string>();
  const result: ScheduleFields = {};
  // Preserve typed fields and stable dependency identity ahead of display text.
  for (const key of [
    ...scheduleFields.filter(k => k !== 'title'),
    'title' as const,
  ]) {
    const field = fields[key];
    if (!field || !valid.has(field) || used.has(field)) continue;
    used.add(field);
    result[key] = field;
  }
  return result;
}
export type Task = {
  key: string;
  id: string;
  title: string;
  start?: number;
  duration: number;
  dependencies: string[];
  progress: number;
  deadline?: number;
  status: string;
  invalid: boolean;
};
export function displayedScheduleTasks(input: Task[]): Task[] {
  return input.slice(0, maxTasks);
}
export type CalculatedTask = Task & {
  earliest: number;
  finish: number;
  slack: number;
  critical: boolean;
  delayed: number;
};
export type ScheduleIssue =
  | 'duplicate'
  | 'invalid'
  | 'cycle'
  | 'missing'
  | 'blocked'
  | 'limit'
  | 'range';
export type Schedule = {
  tasks: CalculatedTask[];
  issues: { key: string; kind: ScheduleIssue }[];
  start: number;
  finish: number;
  progress: number;
};
export function scheduleNumber(value: string, percent = false) {
  const raw = value.trim().replace(',', '.');
  const clean = percent ? raw.replace(/%$/, '').trim() : raw;
  if (!/^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)$/.test(clean)) return;
  const parsed = Number(clean);
  return Number.isFinite(parsed) ? parsed : undefined;
}
export function safeTaskProgress(progress: number) {
  return Number.isFinite(progress) && progress >= 0 && progress <= 100
    ? progress
    : undefined;
}
export function readTasks(
  source: ScheduleSource,
  fields: ScheduleFields
): Task[] {
  return source.rows.slice(0, maxTasks + 1).map(({ key, values }) => {
    const get = (name: ScheduleField) =>
      values.get(fields[name] ?? '')?.trim() ?? '';
    const start = parseDay(get('start'));
    const duration = scheduleNumber(get('duration')) ?? NaN;
    const progress = get('progress')
      ? (scheduleNumber(get('progress'), true) ?? NaN)
      : 0;
    const deadline = parseDay(get('deadline'));
    return {
      key,
      id: get('id') || key,
      title: get('title') || get('id') || key,
      start,
      duration,
      progress,
      deadline,
      status: get('status'),
      dependencies: [
        ...new Set(
          get('dependencies')
            .split(/[,;\n]/)
            .map(s => s.trim())
            .filter(Boolean)
        ),
      ],
      invalid:
        (!!get('start') && start === undefined) ||
        (!!get('deadline') && deadline === undefined) ||
        !Number.isInteger(duration) ||
        duration < 0 ||
        duration > maxDuration ||
        !Number.isFinite(progress) ||
        progress < 0 ||
        progress > 100,
    };
  });
}

// Finish-to-start dependency graph, anchored by task start constraints. A
// duration of zero represents a milestone. Finish is exclusive for nonzero tasks.
export function calculateSchedule(input: Task[], today: number): Schedule {
  const issues: Schedule['issues'] = [];
  const invalid = new Set<string>();
  const issue = (task: Task, kind: ScheduleIssue) => {
    if (!issues.some(i => i.key === task.key && i.kind === kind))
      issues.push({ key: task.key, kind });
    invalid.add(task.key);
  };
  const tasks = displayedScheduleTasks(input);
  if (input.length > maxTasks) issues.push({ key: '', kind: 'limit' });
  const byId = new Map<string, Task>();
  for (const task of tasks) {
    const match = byId.get(task.id);
    if (match) {
      issue(match, 'duplicate');
      issue(task, 'duplicate');
    } else byId.set(task.id, task);
    if (
      task.invalid ||
      !Number.isInteger(task.duration) ||
      task.duration < 0 ||
      task.duration > maxDuration ||
      safeTaskProgress(task.progress) === undefined
    )
      issue(task, 'invalid');
    if (
      (task.start !== undefined &&
        (!supportedDay(task.start) ||
          !supportedDay(task.start + task.duration))) ||
      (task.deadline !== undefined && !supportedDay(task.deadline))
    )
      issue(task, 'range');
  }
  // Establish the valid topological graph *before* choosing the global
  // origin. Otherwise an old date on a cyclic/invalid task can make unrelated
  // undated tasks appear overdue by years.
  const visiting = new Set<string>();
  const valid = new Set<string>();
  const sorted: Task[] = [];
  const visit = (task: Task): boolean => {
    if (invalid.has(task.key)) return false;
    if (visiting.has(task.key)) {
      issue(task, 'cycle');
      return false;
    }
    if (valid.has(task.key)) return true;
    visiting.add(task.key);
    for (const id of task.dependencies) {
      const dep = byId.get(id);
      if (!dep) issue(task, 'missing');
      else if (!visit(dep)) issue(task, 'blocked');
    }
    visiting.delete(task.key);
    if (invalid.has(task.key)) return false;
    valid.add(task.key);
    sorted.push(task);
    return true;
  };
  for (const task of tasks) visit(task);
  const starts = sorted.flatMap(t => (t.start === undefined ? [] : [t.start]));
  const start = starts.length
    ? Math.min(...starts)
    : supportedDay(today)
      ? today
      : todayDay();
  const done = new Map<string, CalculatedTask>();
  const ordered: CalculatedTask[] = [];
  for (const task of sorted) {
    let earliest = task.start ?? start;
    for (const id of task.dependencies) {
      const dep = byId.get(id);
      const result = dep && done.get(dep.key);
      if (result) earliest = Math.max(earliest, result.finish);
      else issue(task, 'blocked');
    }
    if (invalid.has(task.key)) continue;
    const finish = earliest + task.duration;
    if (!supportedDay(earliest) || !supportedDay(finish)) {
      issue(task, 'range');
      continue;
    }
    const delayed = Math.max(
      0,
      task.start !== undefined ? earliest - task.start : 0,
      task.deadline !== undefined ? finish - task.deadline : 0,
      task.progress < 100 ? today - finish : 0
    );
    const result = {
      ...task,
      earliest,
      finish,
      delayed,
      slack: 0,
      critical: false,
    };
    done.set(task.key, result);
    ordered.push(result);
  }
  const finish = Math.max(start, ...ordered.map(task => task.finish));
  const latestFinish = new Map(ordered.map(t => [t.key, finish]));
  for (const task of [...ordered].reverse()) {
    const latest = (latestFinish.get(task.key) ?? finish) - task.duration;
    task.slack = latest - task.earliest;
    task.critical = task.slack === 0;
    for (const dependency of task.dependencies) {
      const before = byId.get(dependency);
      if (before)
        latestFinish.set(
          before.key,
          Math.min(latestFinish.get(before.key) ?? finish, latest)
        );
    }
  }
  const total = ordered.reduce((n, t) => n + t.duration, 0);
  const progress = total
    ? ordered.reduce((n, t) => n + t.duration * t.progress, 0) / total
    : ordered.length
      ? ordered.reduce((n, t) => n + t.progress, 0) / ordered.length
      : 0;
  return {
    tasks: tasks.flatMap(t => done.get(t.key) ?? []),
    issues,
    start,
    finish,
    progress,
  };
}
