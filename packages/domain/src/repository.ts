export interface ListQuery {
  /** Case-insensitive substring match over all string fields. */
  search?: string;
  /** Exact match per field. */
  filters?: Record<string, unknown>;
  sort?: { field: string; dir: "asc" | "desc" };
  /** 1-based. */
  page?: number;
  pageSize?: number;
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export type EntityInput<T> = Omit<T, "id" | "createdAt" | "updatedAt">;

export interface Repository<T extends { id: string }> {
  list(query?: ListQuery): Promise<Page<T>>;
  get(id: string): Promise<T | undefined>;
  create(input: EntityInput<T>): Promise<T>;
  update(id: string, patch: Partial<EntityInput<T>>): Promise<T>;
  remove(id: string): Promise<void>;
}

/** Thrown by a repository when a write fails validation. */
export class ValidationError extends Error {
  constructor(public readonly fieldErrors: Record<string, string[]>) {
    super("Validation failed");
    this.name = "ValidationError";
  }
}
