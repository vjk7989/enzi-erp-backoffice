// E37.2 edge: the style import keeps its own refusal when either half of the save does not fit.
import { readCsv, type CsvTable } from "@enzi/domain/csv";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { activityRepo } from "@/src/data/activity";
import { AUDIT_KEY, resetAll } from "@/src/data/local-store";
import { ALL, styleRepo } from "./data";
import { applyStyleImport } from "./import-data";

const real = Storage.prototype.setItem;

beforeEach(() => resetAll());
afterEach(() => vi.restoreAllMocks());

it.each(["the styles", "the trail"])("refuses the import in its own words when %s do not fit, and works once there is room", async (part) => {
  const file = readCsv("Code,MRP\nbase-layer,2899\ndrift-crew,3899") as CsvTable;
  const styles = (await styleRepo.list(ALL)).items;
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) {
    if ((k === AUDIT_KEY) === (part === "the trail")) throw new DOMException("full", "QuotaExceededError");
    real.call(this, k, v);
  });
  expect(await applyStyleImport(file, "Asha")).toEqual({ ok: false, error: "Nothing was saved: this browser's storage is full." });
  vi.restoreAllMocks();
  expect((await styleRepo.list(ALL)).items).toEqual(styles);
  expect((await activityRepo.list(ALL)).items).toEqual([]);
  expect(localStorage.getItem(AUDIT_KEY)).toBeNull();
  expect(await applyStyleImport(file, "Asha")).toEqual({ ok: true, created: 0, updated: 2 });
});
