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
}: LocalRepositoryOptions<T>): Repository<T> & { createWithId(id: string, input: EntityInput<T>): Promise<T> } {
  const key = `${PREFIX}v${version}:${name}`;
  let memory: T[] | undefined; // used when there is no window (SSR)

  const seeded = (): T[] => {
    return seed.map((r) => schema.parse({ ...r, createdAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP }));
  };

  const load = (): T[] => {
    const s = storage();
    if (!s) return (memory ??= seeded());
    const raw = s.getItem(key);
    if (raw === null) return seeded();
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) throw new Error("not an array");
      return parsed.map((r) => schema.parse(r));
    } catch {
      return seeded();
    }
  };

  const save = (rows: T[]): void => {
    const s = storage();
    if (s) s.setItem(key, JSON.stringify(rows));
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

  const insert = async (id: string, input: EntityInput<T>) => {
    if (id.trim() === "") throw new ValidationError({ id: ["An id is required"] });
    const now = new Date().toISOString();
    const row = validate({ ...input, id, createdAt: now, updatedAt: now });
    // No await between this read and the write, so two calls with one id cannot both pass.
    const rows = load();
    if (rows.some((r) => r.id === id)) throw new ValidationError({ id: ["A record with this id already exists"] });
    save([...rows, row]);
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

    create: (input: EntityInput<T>) => insert(`${idPrefix ? `${idPrefix}-` : ""}${globalThis.crypto.randomUUID()}`, input),

    async update(id, patch) {
      const rows = load();
      const i = rows.findIndex((r) => r.id === id);
      if (i < 0) throw new Error(`${name}: ${id} not found`);
      const row = validate({ ...rows[i], ...patch, id, createdAt: rows[i].createdAt, updatedAt: new Date().toISOString() });
      rows[i] = row;
      save(rows);
      return row;
    },

    async remove(id) {
      save(load().filter((r) => r.id !== id));
    },
  };
}
