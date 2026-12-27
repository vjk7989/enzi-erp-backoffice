import { z } from "zod";
import { readAudit } from "./audit";
import { AUDIT_KEY, createLocalRepository, resetAll } from "./local-store";

const Schema = z.object({ id: z.string(), createdAt: z.string(), updatedAt: z.string(), basicMinor: z.number() });
type Row = z.infer<typeof Schema>;
const repo = createLocalRepository<Row>({ name: "staff-pay", schema: Schema, seed: [{ id: "a", basicMinor: 1111111 }], version: 1 });

beforeEach(() => resetAll());

it("create, update, saveAll and remove on a hidden store name the fields and hide both values (R2)", async () => {
  const { id } = await repo.create({ basicMinor: 2222222 });
  await repo.update(id, { basicMinor: 3333333 });
  await repo.saveAll({ create: [{ basicMinor: 4444444 }], update: [{ id: "a", patch: { basicMinor: 5555555 } }] });
  await repo.remove(id);
  expect(localStorage.getItem(AUDIT_KEY)).not.toMatch(/1111111|2222222|3333333|4444444|5555555/);
  const rows = readAudit();
  expect(rows.map((r) => r.action)).toEqual(["create", "update", "update", "create", "remove"]);
  for (const r of rows) expect(r.changes).toContainEqual({ field: "basicMinor", before: "hidden", after: "hidden" });
});
