"use client";

import { localToday } from "@enzi/domain/dates";
import { STANDARD_ATTRIBUTES, type AttributeDefinition, type AttributeField } from "@enzi/domain/product/attributes";
import { isPickable, levelPath, type Level } from "@enzi/domain/product/hierarchy";
import { skusOf, STYLE_CATEGORIES, type Style } from "@enzi/domain/product/style";
import { styleColumns, styleRows } from "@enzi/domain/product/style-import";
import {
  Button,
  DataTable,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Field,
  FilterChips,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  StatusPill,
  Swatch,
  formatINR,
  statusTone,
} from "@enzi/ui";
import Link from "next/link";
import { useMemo, useState, type ComponentProps } from "react";
import type { SavedFilters } from "@/src/data/saved-lists";
import { useSession } from "@/src/data/session";
import { recordHref } from "@/src/shell/links";
import { ListScreen } from "@/src/shell/list-screen";
import { SavedLists } from "@/src/shell/saved-lists";
import { downloadCsv, toCsv } from "../../buying/reports/csv";
import { canManageStyles } from "./access";
import { useProductTree } from "../product-setup/data";
import { imagesHooks, stylePicture } from "../images/data";
import { ItemImage } from "../images/item-image";
import { ALL, launchText, stylesHooks } from "./data";

const CHIPS = [{ value: "all", label: "All" }, ...STYLE_CATEGORIES.map((c) => ({ value: c, label: c[0].toUpperCase() + c.slice(1) }))];

const NONE = "all";
const retiredMark = (status: string) => (status === "retired" ? " (retired)" : "");

/** Style-level fields a style can carry: the standard catalogue plus active founder fields (each key once). */
function styleFields(defs: AttributeDefinition[]): AttributeField[] {
  const standard = STANDARD_ATTRIBUTES.filter((a) => a.appliesTo === "style").map((a): AttributeField => ({ ...a, required: false }));
  const keys = new Set(standard.map((a) => a.key));
  const founder = defs
    .filter((d) => d.status === "active" && d.appliesTo === "style" && !keys.has(d.key))
    .sort((a, b) => a.label.localeCompare(b.label))
    .map((d): AttributeField => ({ key: d.key, label: d.label, type: d.type, options: d.options, group: d.group, appliesTo: d.appliesTo, required: d.required }));
  return [...standard, ...founder];
}

function matchesValue(field: AttributeField, have: string | number | undefined, want: string): boolean {
  if (want.trim() === "") return true;
  if (have === undefined) return false;
  if (field.type === "text") return String(have).toLowerCase().includes(want.trim().toLowerCase());
  if (field.type === "number") return Number(have) === Number(want);
  return String(have) === want;
}

function AllSelect({ id, label, value, onChange, options }: { id: string; label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  return (
    <Field label={label} htmlFor={id}>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id} className="w-52">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>All</SelectItem>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

export function StylesList() {
  const { user } = useSession();
  const manage = canManageStyles(user);
  const { data, isPending } = stylesHooks.useList(ALL);
  const tree = useProductTree();
  const images = imagesHooks.useList(ALL).data?.items ?? [];
  const [category, setCategory] = useState("all");
  const [division, setDivision] = useState(NONE);
  const [section, setSection] = useState(NONE);
  const [department, setDepartment] = useState(NONE);
  const [fieldKey, setFieldKey] = useState(NONE);
  const [fieldValue, setFieldValue] = useState("");
  const [extra, setExtra] = useState<string[]>([]);

  const fields = useMemo(() => styleFields(tree.fields), [tree.fields]);
  const filterField = fields.find((f) => f.key === fieldKey);
  const pathOf = (s: Style) => (s.departmentId ? levelPath(s.departmentId, tree) : null);

  const divisionName = (id: string) => tree.divisions.find((d) => d.id === id)?.name ?? "";
  const sectionOptions = tree.sections
    .filter((s) => division === NONE || s.divisionId === division)
    .map((s) => ({ value: s.id, label: `${divisionName(s.divisionId)} · ${s.name}${retiredMark(s.status)}` }));
  const departmentOptions = tree.departments.flatMap((d) => {
    const p = levelPath(d.id, tree);
    if (!p || (division !== NONE && p.division.id !== division) || (section !== NONE && p.section.id !== section)) return [];
    return [{ value: d.id, label: `${p.division.name} · ${p.section.name} · ${d.name}${retiredMark(d.status)}` }];
  });

  const all = useMemo(() => data?.items ?? [], [data]);
  const { divisions, sections, departments } = tree;
  const shown = useMemo(
    () =>
      all.filter((s) => {
        if (category !== "all" && s.category !== category) return false;
        const p = s.departmentId ? levelPath(s.departmentId, { divisions, sections, departments }) : null;
        if (division !== NONE && p?.division.id !== division) return false;
        if (section !== NONE && p?.section.id !== section) return false;
        if (department !== NONE && s.departmentId !== department) return false;
        return !filterField || matchesValue(filterField, s.attributes?.[filterField.key], fieldValue);
      }),
    [all, divisions, sections, departments, category, division, section, department, filterField, fieldValue],
  );

  /** A saved value that is gone or retired reads as "All". */
  const applySaved = (saved: SavedFilters) => {
    const text = (key: string) => (typeof saved[key] === "string" ? saved[key] : "");
    const level = (kind: Level["kind"], key: string) => (isPickable({ kind, id: text(key) }, tree) ? text(key) : NONE);
    const field = fields.find((f) => f.key === text("field"));
    const value = text("value");
    const columns = saved.columns;
    setCategory(CHIPS.some((c) => c.value === text("category")) ? text("category") : "all");
    setDivision(level("division", "division"));
    setSection(level("section", "section"));
    setDepartment(level("department", "department"));
    setFieldKey(field?.key ?? NONE);
    setFieldValue(field && (field.type !== "pick" || field.options?.includes(value)) ? value : "");
    setExtra(Array.isArray(columns) ? columns.filter((key) => fields.some((f) => f.key === key)) : []);
  };

  /** The filtered styles as the style file (E5 §3.1); the byte-order mark keeps Excel reading it as UTF-8. */
  const exportShown = () => {
    const cols = styleColumns(tree);
    downloadCsv(`styles-${localToday()}.csv`, "\uFEFF" + toCsv(cols.map((c) => c.heading), styleRows(shown, cols, tree)));
  };

  const addable = fields.filter((f) => !extra.includes(f.key));
  const fieldColumns: ComponentProps<typeof DataTable<Style>>["columns"] = extra.flatMap((key) => {
    const f = fields.find((x) => x.key === key);
    return f ? [{ id: `field-${f.key}`, header: f.label, accessorFn: (s: Style) => s.attributes?.[f.key] ?? "" }] : [];
  });

  const columns: ComponentProps<typeof DataTable<Style>>["columns"] = [
    {
      accessorKey: "name",
      header: "Style",
      cell: ({ row: { original: s } }) => (
        <span className="inline-flex items-center gap-2">
          <ItemImage src={stylePicture(images, s)?.src} swatch={s.colours[0]?.swatch ?? "bone"} alt={s.name} size="sm" />
          <Link href={recordHref("styles", s.id)} className="font-semibold text-primary-text underline">
            {s.name}
          </Link>
        </span>
      ),
    },
    { accessorKey: "code", header: "Code", cell: ({ getValue }) => <span className="font-mono text-[13px]">{getValue<string>()}</span> },
    { id: "division", header: "Division", accessorFn: (s) => pathOf(s)?.division.name ?? "" },
    { id: "section", header: "Section", accessorFn: (s) => pathOf(s)?.section.name ?? "" },
    { id: "department", header: "Department", accessorFn: (s) => pathOf(s)?.department.name ?? "" },
    { accessorKey: "category", header: "Category", cell: ({ getValue }) => <span className="capitalize">{getValue<string>()}</span> },
    {
      id: "colours",
      header: "Colours",
      enableSorting: false,
      accessorFn: (s) => s.colours.map((c) => c.name).join(" "),
      cell: ({ row: { original: s } }) => (
        <span className="inline-flex items-center gap-1">
          {s.colours.map((c) => (
            <Swatch key={c.code} color={c.swatch} />
          ))}
          <span className="sr-only">{s.colours.map((c) => c.name).join(", ")}</span>
        </span>
      ),
    },
    ...fieldColumns,
    { id: "skus", header: "SKUs", accessorFn: (s) => skusOf(s).length },
    { accessorKey: "mrp", header: "MRP", cell: ({ getValue }) => formatINR(getValue<number>()) },
    { id: "launch", header: "Launch", accessorFn: (s) => (s.launchOn ? launchText(s.launchOn) : "") },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ getValue }) => <StatusPill tone={statusTone(getValue<string>())}>{getValue<string>() === "active" ? "Active" : "Discontinued"}</StatusPill>,
    },
  ];

  return (
    <ListScreen
      eyebrow="Stock"
      title="Styles and sizes"
      subtitle="Every style we sell, with its colours and sizes. Each colour in each size is one SKU."
      actions={
        <div className="flex flex-wrap justify-end gap-2">
          <Button asChild variant="outline">
            <Link href="/stock/styles/tax">Tax master</Link>
          </Button>
          {manage && (
            <>
              <Button asChild variant="outline">
                <Link href="/stock/styles/setup">Product setup</Link>
              </Button>
              <Button asChild variant="outline">
                <Link href="/stock/styles/import">Import styles</Link>
              </Button>
              <Button variant="outline" disabled={isPending || tree.isPending || shown.length === 0} onClick={exportShown}>
                {`Export ${shown.length} ${shown.length === 1 ? "style" : "styles"}`}
              </Button>
              <Button asChild>
                <Link href="/stock/styles/new">New style</Link>
              </Button>
            </>
          )}
        </div>
      }
      filters={
        <div className="flex w-full flex-col gap-4">
          <FilterChips aria-label="Category" options={CHIPS} value={category} onValueChange={setCategory} />
          <div className="flex flex-wrap items-end gap-4">
            <AllSelect
              id="styles-division"
              label="Division"
              value={division}
              onChange={(v) => {
                setDivision(v);
                setSection(NONE);
                setDepartment(NONE);
              }}
              options={tree.divisions.map((d) => ({ value: d.id, label: d.name + retiredMark(d.status) }))}
            />
            <AllSelect
              id="styles-section"
              label="Section"
              value={section}
              onChange={(v) => {
                setSection(v);
                setDepartment(NONE);
              }}
              options={sectionOptions}
            />
            <AllSelect id="styles-department" label="Department" value={department} onChange={setDepartment} options={departmentOptions} />
          </div>
          <div className="flex flex-wrap items-end gap-4">
            <AllSelect
              id="styles-field"
              label="Field"
              value={fieldKey}
              onChange={(v) => {
                setFieldKey(v);
                setFieldValue("");
              }}
              options={fields.map((f) => ({ value: f.key, label: f.label }))}
            />
            {filterField && (
              <Field label="Value" htmlFor="styles-field-value">
                {filterField.type === "pick" ? (
                  <Select value={fieldValue || NONE} onValueChange={(v) => setFieldValue(v === NONE ? "" : v)}>
                    <SelectTrigger id="styles-field-value" className="w-52">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>Any</SelectItem>
                      {(filterField.options ?? []).map((o) => (
                        <SelectItem key={o} value={o}>
                          {o}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <Input
                    id="styles-field-value"
                    type={filterField.type === "number" ? "number" : filterField.type === "date" ? "date" : "text"}
                    value={fieldValue}
                    onChange={(e) => setFieldValue(e.target.value)}
                    className="w-52"
                  />
                )}
              </Field>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline">Add column</Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                {addable.map((f) => (
                  <DropdownMenuItem key={f.key} onSelect={() => setExtra([...extra, f.key])}>
                    {f.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          {!tree.isPending && <SavedLists screen="styles" filters={{ category, division, section, department, field: fieldKey, value: fieldValue, columns: extra }} onApply={applySaved} />}
        </div>
      }
      rows={shown}
      total={all.length}
      noun="styles"
      columns={columns}
      searchable
      loading={isPending || tree.isPending}
      emptyText="No style matches this filter."
    />
  );
}
