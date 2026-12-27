import {
  ValidationError,
  type EntityInput,
  type ListQuery,
  type Page,
  type Repository,
} from "@enzi/domain";
import type { ZodType } from "zod";

type Entity = { id: string; createdAt: string; updatedAt: string };

export interface LocalRepositoryOptions<T extends Entity> {
  name: string;
  schema: ZodType<T>;
  /** Seed rows carry an id; timestamps are stamped on load. */
  seed: ReadonlyArray<Omit<T, "createdAt" | "updatedAt">>;
  /** Bump to discard data saved under an older shape. */
  version: number;
  /** New rows get ids like "inv-<uuid>", so a link shows what it points at. */
  idPrefix?: string;
}

const PREFIX = "enzi:";
const SEED_TIMESTAMP = "2026-01-01T00:00:00.000Z";

export const AUDIT_KEY = "enzi:v1:audit";
const SESSION_ID_KEY = "enzi:v1:session";
const AUDIT_CAP = 2000;
/** Stores that are themselves logs: auditing them would only repeat what they already say. */
const NOT_AUDITED = new Set(["activity", "outbox", "messages", "item-images"]);
/** Stores whose values must not be readable in the trail (R2). The row keeps the field names; before and after read "hidden". */
const HIDDEN_VALUES = new Set(["staff-pay", "payroll-runs"]);

export interface AuditChange {
  field: string;
  before?: unknown;
  after?: unknown;
}
export interface AuditRow {
  id: string;
  at: string;
  /** The signed-in user's id, or "system" when nobody is. */
  by: string;
  store: string;
  recordId: string;
  action: "create" | "update" | "remove";
  changes: AuditChange[];
}

const sameValue = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The top-level fields that differ; createdAt and updatedAt are bookkeeping, not changes. */
function diff(before: object | undefined, after: object | undefined): AuditChange[] {
  const b = (before ?? {}) as Record<string, unknown>;
  const a = (after ?? {}) as Record<string, unknown>;
  const fields = new Set([...Object.keys(b), ...Object.keys(a)]);
  fields.delete("createdAt");
  fields.delete("updatedAt");
  return [...fields].filter((f) => !sameValue(b[f], a[f])).map((field) => ({ field, before: b[field], after: a[field] }));
}

type Change = [recordId: string, action: AuditRow["action"], before: object | undefined, after: object | undefined];

/**
 * The trail with one line added per change that changed something; undefined when there is nothing to add.
 * Lines are newline-separated JSON: an append is a string concatenation, never a parse and rewrite of the older rows.
 * Past the cap, the oldest lines are cut off the front.
 */
function trailWith(s: Storage, store: string, changes: Change[]): string | undefined {
  if (NOT_AUDITED.has(store)) return;
  const at = new Date().toISOString();
  const by = s.getItem(SESSION_ID_KEY) ?? "system";
  const added = changes.flatMap(([recordId, action, before, after]) => {
    let fields = diff(before, after);
    if (fields.length === 0) return [];
    if (HIDDEN_VALUES.has(store)) fields = fields.map(({ field }) => ({ field, before: "hidden", after: "hidden" }));
    const row: AuditRow = { id: globalThis.crypto.randomUUID(), at, by, store, recordId, action, changes: fields };
    return [JSON.stringify(row)];
  });
  if (added.length === 0) return;
  const old = s.getItem(AUDIT_KEY);
  const text = (old ? [old, ...added] : added).join("\n");
  let lines = 1;
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) lines += 1;
  let from = 0;
  for (; lines > AUDIT_CAP; lines -= 1) from = text.indexOf("\n", from) + 1;
  return text.slice(from);
}

/** Adds one line to the trail, written straight to storage (not through a repository, so it cannot audit itself). */
function audit(store: string, ...change: Change): void {
  const s = storage();
  const text = s && trailWith(s, store, [change]);
  if (!s || !text) return;
  try {
    s.setItem(AUDIT_KEY, text);
  } catch {
    // The trail is a convenience: a full disk must never stop a save.
  }
}

const STORAGE_FULL = "This browser's storage is full. Export what you need, then reset the demo data.";

const storageFullListeners = new Set<(message: string) => void>();

/** Called with the sentence each time storage refuses a write. Returns the function that stops listening. */
export function onStorageFull(fn: (message: string) => void): () => void {
  storageFullListeners.add(fn);
  return () => void storageFullListeners.delete(fn);
}

/** setItem that says in plain words when the storage is full: tells the listeners, then throws. */
export function write(s: Storage, key: string, value: string): void {
  try {
    s.setItem(key, value);
  } catch (e) {
    const name = (e as { name?: string } | null)?.name;
    if (name !== "QuotaExceededError" && name !== "NS_ERROR_DOM_QUOTA_REACHED") throw e;
    storageFullListeners.forEach((fn) => fn(STORAGE_FULL));
    // Still a DOMException, so callers that tell a storage refusal from a fault go on doing so.
    throw new DOMException(STORAGE_FULL, "QuotaExceededError");
  }
}

function storage(): Storage | undefined {
  return typeof window === "undefined" ? undefined : window.localStorage;
}

/** Removes every persisted demo collection, so repositories fall back to their seed. */
export function resetAll(): void {
  const s = storage();
  if (!s) return;
  for (const key of Object.keys(s).filter((k) => k.startsWith(PREFIX))) s.removeItem(key);
}

function matchesSearch(row: object, search: string): boolean {
  const needle = search.toLowerCase();
  return Object.values(row).some(
    (v) => (typeof v === "string" || typeof v === "number") && String(v).toLowerCase().includes(needle),
  );
}

function compare(a: unknown, b: unknown): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a ?? "").localeCompare(String(b ?? ""));
}

export function createLocalRepository<T extends Entity>({
  name,
  schema,
  seed,
  version,
  idPrefix,
}: LocalRepositoryOptions<T>): Repository<T> & {
  createWithId(id: string, input: EntityInput<T>): Promise<T>;
  saveAll(changes: {
    create: EntityInput<T>[];
    update: { id: string; patch: Partial<EntityInput<T>> }[];
  }): Promise<{ created: T[]; updated: T[] }>;
} {
  const key = `${PREFIX}v${version}:${name}`;
  let memory: T[] | undefined; // used when there is no window (SSR)

  const seeded = (): T[] => {
    return seed.map((r) => schema.parse({ ...r, createdAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP }));
  };

  const parse = (raw: string | null): T[] => {
    if (raw === null) return seeded();
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) throw new Error("not an array");
      return parsed.map((r) => schema.parse(r));
    } catch {
      return seeded();
    }
  };

  // Keyed on the stored text, so a write from anywhere (this tab, another, a reset) is seen without telling the cache.
  let cache: { raw: string | null; rows: T[] } | undefined;
  /** A new array each call; the row objects are shared, so never change one in place. */
  const load = (): T[] => {
    const s = storage();
    if (!s) return [...(memory ??= seeded())];
    const raw = s.getItem(key);
    if (!cache || cache.raw !== raw) cache = { raw, rows: parse(raw) };
    return [...cache.rows];
  };

  const save = (rows: T[]): void => {
    const s = storage();
    if (s) write(s, key, JSON.stringify(rows));
    else memory = rows;
  };

  const validate = (candidate: unknown): T => {
    const result = schema.safeParse(candidate);
    if (result.success) return result.data;
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of result.error.issues) {
      const field = issue.path.join(".") || "_";
      (fieldErrors[field] ??= []).push(issue.message);
    }
    throw new ValidationError(fieldErrors);
  };

  const newId = () => `${idPrefix ? `${idPrefix}-` : ""}${globalThis.crypto.randomUUID()}`;

  /** The record with the patch applied and checked; nothing is saved. */
  const patched = (before: T, patch: Partial<EntityInput<T>>): T =>
    validate({ ...before, ...patch, id: before.id, createdAt: before.createdAt, updatedAt: new Date().toISOString() });

  const insert = async (id: string, input: EntityInput<T>) => {
    if (id.trim() === "") throw new ValidationError({ id: ["An id is required"] });
    const now = new Date().toISOString();
    const row = validate({ ...input, id, createdAt: now, updatedAt: now });
    // No await between this read and the write, so two calls with one id cannot both pass.
    const rows = load();
    if (rows.some((r) => r.id === id)) throw new ValidationError({ id: ["A record with this id already exists"] });
    save([...rows, row]);
    audit(name, id, "create", undefined, row);
    return row;
  };

  return {
    /** For a record whose id is already on other records (an order's stock movements). */
    createWithId: insert,
    async list(query: ListQuery = {}): Promise<Page<T>> {
      const { search, filters, sort, page = 1, pageSize = 25 } = query;
      let rows = load() as Array<T & Record<string, unknown>>;
      if (search) rows = rows.filter((r) => matchesSearch(r, search));
      if (filters) {
        for (const [field, want] of Object.entries(filters)) {
          if (want === undefined) continue;
          rows = rows.filter((r) => (Array.isArray(want) ? want.includes(r[field]) : r[field] === want));
        }
      }
      if (sort) {
        const dir = sort.dir === "desc" ? -1 : 1;
        rows = [...rows].sort((a, b) => dir * compare(a[sort.field], b[sort.field]));
      }
      const start = (page - 1) * pageSize;
      const items = Number.isInteger(page) && page >= 1 ? rows.slice(start, start + pageSize) : [];
      return { items, total: rows.length, page, pageSize };
    },

    async get(id) {
      return load().find((r) => r.id === id);
    },

    create: (input: EntityInput<T>) => insert(newId(), input),

    /** All or nothing: every row is checked first, then the trail and the store are each written once. */
    async saveAll({ create, update }) {
      const rows = load();
      const changed = update.map(({ id, patch }) => {
        const i = rows.findIndex((r) => r.id === id);
        if (i < 0) throw new Error(`${name}: ${id} not found`);
        const before = rows[i];
        const row = patched(before, patch);
        rows[i] = row;
        return { before, row };
      });
      const now = new Date().toISOString();
      const created = create.map((input) => validate({ ...input, id: newId(), createdAt: now, updatedAt: now }));
      const s = storage();
      const trail =
        s &&
        trailWith(s, name, [
          ...changed.map(({ before, row }): Change => [row.id, "update", before, row]),
          ...created.map((row): Change => [row.id, "create", undefined, row]),
        ]);
      const oldTrail = s?.getItem(AUDIT_KEY);
      // The trail goes first: if it does not fit, nothing is saved, so no saved row is ever without its line.
      if (s && trail) write(s, AUDIT_KEY, trail);
      try {
        save([...rows, ...created]);
      } catch (e) {
        if (s && trail) {
          if (oldTrail) s.setItem(AUDIT_KEY, oldTrail);
          else s.removeItem(AUDIT_KEY);
        }
        throw e;
      }
      return { created, updated: changed.map((c) => c.row) };
    },

    async update(id, patch) {
      const rows = load();
      const i = rows.findIndex((r) => r.id === id);
      if (i < 0) throw new Error(`${name}: ${id} not found`);
      const before = rows[i];
      const row = patched(before, patch);
      rows[i] = row;
      save(rows);
      audit(name, id, "update", before, row);
      return row;
    },

    async remove(id) {
      const rows = load();
      const gone = rows.find((r) => r.id === id);
      save(rows.filter((r) => r.id !== id));
      if (gone) audit(name, id, "remove", gone, undefined);
    },
  };
}
