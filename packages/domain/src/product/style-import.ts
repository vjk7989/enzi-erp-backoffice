import type { PlanLine, CsvTable } from "../csv";
import { isRealDate } from "../dates";
import { STANDARD_ATTRIBUTES, checkValues, fieldsFor, type AttributeDefinition, type AttributeField } from "./attributes";
import { bundleMoney, bundleMrp, type Bundle } from "./bundle";
import { departmentDefaults, isPickable, levelPath, type HierarchyTree, type LevelPath } from "./hierarchy";
import { hsnUseProblem, type HsnCode } from "./hsn";
import { STYLE_SIZES, STYLE_STATUSES, StyleFieldsSchema, skusOf, type Style, type StyleColour, type StyleSize } from "./style";

export type StyleTree = HierarchyTree & { fields: AttributeDefinition[] };
export type StyleInput = Omit<Style, "id" | "createdAt" | "updatedAt">;
export type StyleImportData = {
  styles: readonly Style[];
  tree: StyleTree;
  hsnCodes: Array<Pick<HsnCode, "code">>;
  bundles: readonly Bundle[];
};
export type StylePlan = {
  /** One per file line, in file order. */
  lines: PlanLine[];
  create: StyleInput[];
  update: { id: string; patch: Partial<StyleInput> }[];
};

const FIXED = [
  ["code", "Code"],
  ["name", "Name"],
  ["departmentId", "Department"],
  ["season", "Season"],
  ["colours", "Colours"],
  ["sizes", "Sizes"],
  ["mrp", "MRP"],
  ["memberPrice", "Member price"],
  ["cost", "Cost"],
  ["hsn", "HSN"],
  ["status", "Status"],
  ["launchOn", "Launch date"],
] as const;
type FixedKey = (typeof FIXED)[number][0];

/** A column of the style file: one of the fixed twelve, or a style field (`field` is set). */
export type StyleColumn = { key: string; heading: string; field?: AttributeField };

const pathOf = (p: LevelPath) => ({
  divisionId: p.division.id,
  sectionId: p.section.id,
  departmentId: p.department.id,
  requiredKeys: p.department.requiredKeys,
});

/** The columns in file order. With a department, only the fields that department has. */
export function styleColumns(tree: StyleTree, departmentId?: string): StyleColumn[] {
  const founder = tree.fields
    .filter((d) => d.status === "active" && d.appliesTo === "style")
    .sort((a, b) => a.label.localeCompare(b.label));
  const fields: AttributeField[] = [
    ...STANDARD_ATTRIBUTES.filter((a) => a.appliesTo === "style").map((a) => ({ ...a, required: false })),
    ...founder,
  ];
  const columns: StyleColumn[] = FIXED.map(([key, heading]) => ({ key, heading }));
  const taken = new Set(columns.map((c) => c.heading.toLowerCase()));
  // Headings are settled over every field, so a department's template reads back like the full file.
  for (const field of fields) {
    const heading = taken.has(field.label.toLowerCase()) ? `${field.label} (${field.key})` : field.label;
    taken.add(heading.toLowerCase());
    columns.push({ key: field.key, heading, field });
  }
  const path = departmentId ? levelPath(departmentId, tree) : null;
  if (!path) return columns;
  const own = new Set(fieldsFor(pathOf(path), tree.fields, "style").map((f) => f.key));
  return columns.filter((c) => !c.field || own.has(c.field.key));
}

type Draft = Partial<StyleInput>;

const pathText = (p: LevelPath) => `${p.division.name} > ${p.section.name} > ${p.department.name}`;
const colourText = (c: StyleColour) => `${c.code}:${c.name}:${c.swatch}`;

/** The text of one cell. */
function written(style: Draft, column: StyleColumn, tree: StyleTree): string {
  if (column.field) return String(style.attributes?.[column.key] ?? "");
  const key = column.key as FixedKey;
  if (key === "departmentId") {
    const path = style.departmentId ? levelPath(style.departmentId, tree) : null;
    return path ? pathText(path) : "";
  }
  if (key === "colours") return (style.colours ?? []).map(colourText).join("; ");
  if (key === "sizes") return STYLE_SIZES.filter((s) => style.sizes?.includes(s)).join(" ");
  return String(style[key] ?? "");
}

export function styleRows(styles: readonly Style[], columns: readonly StyleColumn[], tree: StyleTree): string[][] {
  return styles.map((style) => columns.map((column) => written(style, column, tree)));
}

/** YYYY-MM-DD from `2026-12-20`, `20-12-2026` or `20/12/2026` (day first), or null. */
function readDate(text: string): string | null {
  const dayFirst = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(text);
  const iso = dayFirst ? `${dayFirst[3]}-${dayFirst[2]!.padStart(2, "0")}-${dayFirst[1]!.padStart(2, "0")}` : text;
  return isRealDate(iso) ? iso : null;
}

const BAD_DATE = "use a real date, like 2026-12-20 or 20-12-2026 (day first).";

function readColours(text: string, before: StyleColour[]): { colours: StyleColour[] } | { problems: string[] } {
  // A name with ; or : cannot be told apart from the separators, so such a cell cannot be edited by file.
  const unwritable = before.find((c) => /[;:]/.test(c.code + c.name));
  if (unwritable) {
    return { problems: [`Colour ${unwritable.name} has ; or : in it, so this cell cannot be changed by file. Edit the style on screen.`] };
  }
  const problems: string[] = [];
  const given = new Map<string, { name: string; swatch: string }>();
  for (const entry of text.split(";").map((e) => e.trim()).filter(Boolean)) {
    const [rawCode = "", name = "", swatch = "", ...rest] = entry.split(":").map((part) => part.trim());
    const code = rawCode.toLowerCase();
    if (!/^[a-z0-9]+$/.test(code) || !name || rest.length > 0) {
      problems.push(`Colour "${entry}" must be written code:Name:swatch, with a code of letters and digits and no ; or : in the name.`);
    } else if (given.has(code)) problems.push(`Colour code ${code} is written twice.`);
    else given.set(code, { name, swatch });
  }
  if (problems.length > 0) return { problems };
  if (given.size === 0) return { problems: ["Add at least one colour."] };
  for (const c of before) {
    if (!given.has(c.code)) problems.push(`The file leaves out colour ${c.name}. A file can add colours, not remove them.`);
  }
  if (problems.length > 0) return { problems };
  // Colours already on the style keep their order and, when none is written, their swatch.
  const kept = before.map((c) => ({ code: c.code, name: given.get(c.code)!.name, swatch: given.get(c.code)!.swatch || c.swatch }));
  const added = [...given]
    .filter(([code]) => !before.some((c) => c.code === code))
    .map(([code, c]) => ({ code, name: c.name, swatch: c.swatch || "stone" }));
  return { colours: [...kept, ...added] };
}

function readSizes(text: string, before: StyleSize[]): { sizes: StyleSize[] } | { problems: string[] } {
  const given = text.toUpperCase().split(/\s+/).filter(Boolean);
  const problems: string[] = [];
  for (const [i, size] of given.entries()) {
    if (!(STYLE_SIZES as readonly string[]).includes(size)) problems.push(`"${size}" is not a size. Use ${STYLE_SIZES.join(" ")}, with spaces between.`);
    else if (given.indexOf(size) !== i) problems.push(`Size ${size} is written twice.`);
  }
  if (problems.length === 0 && given.length === 0) problems.push("Pick at least one size.");
  if (problems.length === 0) {
    for (const size of before) {
      if (!given.includes(size)) problems.push(`The file leaves out size ${size}. A file can add sizes, not remove them.`);
    }
  }
  return problems.length > 0 ? { problems } : { sizes: STYLE_SIZES.filter((s) => given.includes(s)) };
}

/** Puts one changed cell into the draft, or returns why it cannot be read. */
function readCell(draft: Draft, column: StyleColumn, text: string, before: Style | undefined, tree: StyleTree): string[] {
  const { heading, field } = column;
  if (field) {
    const attributes = { ...draft.attributes };
    if (!text) delete attributes[column.key];
    else if (field.type === "number") {
      if (!Number.isFinite(Number(text))) return [`${heading}: write a plain number.`];
      attributes[column.key] = Number(text);
    } else if (field.type === "date") {
      const date = readDate(text);
      if (!date) return [`${heading}: ${BAD_DATE}`];
      attributes[column.key] = date;
    } else attributes[column.key] = text;
    draft.attributes = attributes;
    return [];
  }
  const key = column.key as Exclude<FixedKey, "code">;
  switch (key) {
    case "name":
    case "season":
    case "hsn":
      if (text) draft[key] = text;
      // A new style with no HSN takes the department's.
      else if (key !== "hsn" || before) return [`${heading} cannot be blank.`];
      return [];
    case "departmentId": {
      if (!text) return before ? ["Pick a department."] : [];
      const wanted = text.split(">").map((part) => part.trim().toLowerCase()).join(">");
      const matches = tree.departments.filter((d) => {
        const p = levelPath(d.id, tree);
        return p && [p.division.name, p.section.name, p.department.name].join(">").toLowerCase() === wanted;
      });
      const match = matches.find((d) => isPickable({ kind: "department", id: d.id }, tree)) ?? matches[0];
      if (!match) return [`There is no department "${text}". Write it as Division > Section > Department.`];
      draft.departmentId = match.id;
      return [];
    }
    case "colours": {
      const read = readColours(text, before?.colours ?? []);
      if ("problems" in read) return read.problems;
      draft.colours = read.colours;
      return [];
    }
    case "sizes": {
      // A new style with no sizes takes the department's.
      if (!text && !before) return [];
      const read = readSizes(text, before?.sizes ?? []);
      if ("problems" in read) return read.problems;
      draft.sizes = read.sizes;
      return [];
    }
    case "mrp":
    case "memberPrice":
    case "cost":
      if (!text) {
        if (key === "memberPrice") draft.memberPrice = undefined;
        else if (before) return [`${heading} cannot be blank.`];
        return [];
      }
      if (!/^\d+(\.\d{1,2})?$/.test(text) || !(Number(text) > 0)) {
        return [`${heading} "${text}": write rupees above 0 with at most 2 decimals and no commas, like 2499.50.`];
      }
      draft[key] = Number(text);
      return [];
    case "status": {
      const status = STYLE_STATUSES.find((s) => s === text.toLowerCase());
      if (status) draft.status = status;
      else if (text || before) return [`Status must be ${STYLE_STATUSES.join(" or ")}.`];
      return [];
    }
    case "launchOn": {
      const date = text ? readDate(text) : undefined;
      if (date === null) return [`${heading}: ${BAD_DATE}`];
      draft.launchOn = date;
      return [];
    }
  }
}

const REQUIRED: [keyof StyleInput, string][] = [
  ["name", "Enter a name."],
  ["departmentId", "Pick a department."],
  ["season", "Enter a season."],
  ["colours", "Add at least one colour."],
  ["sizes", "Pick at least one size."],
  ["mrp", "Enter the MRP."],
  ["cost", "Enter the cost."],
  ["hsn", "Enter the HSN code."],
];

type Row = PlanLine & { problems: string[]; style?: Style; draft: Draft; changes: string[] };

/** What a file would do to the styles, line by line, or why the whole file cannot be used. Nothing is saved. */
export function planStyleImport(table: CsvTable, data: StyleImportData): StylePlan | { error: string } {
  const { tree } = data;
  const byHeading = new Map(styleColumns(tree).map((c) => [c.heading.toLowerCase(), c]));
  const columns: StyleColumn[] = [];
  for (const heading of table.headings) {
    const column = byHeading.get(heading.trim().toLowerCase());
    if (!column) return { error: `Unknown column '${heading}'. Remove it, or check the field list in Settings.` };
    columns.push(column);
  }
  const codeAt = columns.findIndex((c) => c.key === "code");
  if (codeAt < 0) return { error: "This file has no Code column. Add a Code column with each style's code." };

  const codes = table.rows.map((r) => r.cells[codeAt]!.trim().toLowerCase());

  const rows = table.rows.map((source, index): Row => {
    const code = codes[index]!;
    const style = data.styles.find((s) => s.code === code);
    const row: Row = { line: source.line, code, action: "error", text: "", problems: [], style, draft: {}, changes: [] };
    // The cells of such a line may sit under the wrong headings, so nothing else is read from it.
    if (source.problem) {
      row.problems.push(source.problem);
      return row;
    }
    if (!code) row.problems.push("Enter a code.");
    else if (!StyleFieldsSchema.shape.code.safeParse(code).success) row.problems.push("Code: use lower-case letters, digits and single hyphens.");
    const same = table.rows.filter((_, i) => code && codes[i] === code).map((r) => r.line);
    if (same.length > 1) row.problems.push(`Code ${code} is used on lines ${same.join(" and ")}.`);

    const draft: Draft = style ? { ...style } : { code, attributes: {} };
    const unread = new Set<string>();
    columns.forEach((column, i) => {
      const cell = source.cells[i]!;
      const text = cell.trim();
      if (column.key === "code") return;
      if (style) {
        const old = written(style, column, tree);
        if (cell === old || text === old) return;
      }
      const problems = readCell(draft, column, text, style, tree);
      if (problems.length > 0) unread.add(column.key);
      row.problems.push(...problems);
    });
    row.draft = draft;
    if (style) {
      row.changes = columns
        .filter((c) => written(draft, c, tree) !== written(style, c, tree) && c.key !== "code")
        .map((c) => `${c.heading} ${written(style, c, tree) || "blank"} → ${written(draft, c, tree) || "blank"}`);
      // A line that changes nothing is not checked.
      if (row.changes.length === 0 && row.problems.length === 0) return row;
    }

    const path = draft.departmentId ? levelPath(draft.departmentId, tree) : null;
    if (path) {
      const defaults = departmentDefaults(path.department, path.section);
      draft.category = defaults.category;
      draft.gender = defaults.gender;
      if (!style) {
        draft.sizes ??= defaults.sizes;
        draft.hsn ??= defaults.hsn;
      }
      if (draft.departmentId !== style?.departmentId && !isPickable({ kind: "department", id: path.department.id }, tree)) {
        row.problems.push(`${pathText(path)} is retired. Pick an active department.`);
      }
    }
    if (!style) draft.status ??= "active";
    for (const [key, sentence] of REQUIRED) {
      // Sizes and HSN of a new style come from the department, so without one there is nothing to ask for.
      const fromDepartment = !style && !path && (key === "sizes" || key === "hsn");
      if (draft[key] === undefined && !unread.has(key) && !fromDepartment) row.problems.push(sentence);
    }
    const hsnProblem = draft.hsn && hsnUseProblem(draft.hsn, data.hsnCodes, "form");
    if (hsnProblem) row.problems.push(hsnProblem);
    if (draft.memberPrice !== undefined && draft.mrp !== undefined && draft.memberPrice >= draft.mrp) {
      row.problems.push("The member price must stay below the MRP.");
    }
    if (path) {
      const own = fieldsFor(pathOf(path), tree.fields, "style");
      for (const c of columns) {
        const value = c.field ? written(draft, c, tree) : "";
        if (value && value !== (style ? written(style, c, tree) : "") && !own.some((f) => f.key === c.key)) {
          row.problems.push(`${c.field!.label} does not apply to ${path.department.name}.`);
        }
      }
      const fields = own.filter((f) => !unread.has(f.key));
      row.problems.push(...Object.entries(checkValues(fields, draft.attributes ?? {})).map(([key, message]) => {
        const label = fields.find((f) => f.key === key)!.label;
        return message.includes(label) ? message : `${label}: ${message}`;
      }));
    }
    return row;
  });

  addBundleProblems(rows, data);

  const plan: StylePlan = { lines: [], create: [], update: [] };
  for (const { line, code, problems, style, draft, changes } of rows) {
    if (problems.length > 0) plan.lines.push({ line, code, action: "error", text: problems.join(" ") });
    else if (!style) {
      plan.create.push(draft as StyleInput);
      plan.lines.push({ line, code, action: "create", text: `New style: ${draft.name}` });
    } else if (changes.length > 0) {
      const patch: Draft & { id?: string; createdAt?: string; updatedAt?: string } = { ...draft };
      // Only what differs is sent, so barcodes, stage lists and per-SKU values are left alone.
      for (const key of Object.keys(patch) as (keyof typeof patch)[]) {
        if (patch[key] === (style as typeof patch)[key]) delete patch[key];
      }
      plan.update.push({ id: style.id, patch });
      plan.lines.push({ line, code, action: "update", text: changes.join("; ") });
    } else plan.lines.push({ line, code, action: "unchanged", text: "No change" });
  }
  return plan;
}

/** An MRP cut must not leave an active bundle priced above the MRP of its items (with every cut in the file applied). */
function addBundleProblems(rows: Row[], { styles, bundles }: StyleImportData) {
  const cuts = new Map(
    rows.flatMap((r) => (r.style && r.draft.mrp !== undefined && r.draft.mrp < r.style.mrp ? [[r.style.id, r] as const] : [])),
  );
  if (cuts.size === 0) return;
  const after = styles.map((s) => ({ ...s, mrp: cuts.get(s.id)?.draft.mrp ?? s.mrp }));
  for (const bundle of bundles) {
    if (bundle.status !== "active") continue;
    const mrp = bundleMrp(bundle.skuIds, after);
    if (bundle.price <= mrp) continue;
    for (const row of cuts.values()) {
      if (skusOf(row.style!).some((sku) => bundle.skuIds.includes(sku.id))) {
        row.problems.push(
          `This MRP leaves bundle ${bundle.code} (${bundle.name}) priced at ${bundleMoney(bundle.price)}, above the ${bundleMoney(mrp)} MRP of its items.`,
        );
      }
    }
  }
}
