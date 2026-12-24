"use client";

import { levelPath, isPickable } from "@enzi/domain/product/hierarchy";
import { STYLE_SIZES, STYLE_STATUSES } from "@enzi/domain/product/style";
import { styleColumns, type StyleColumn, type StyleTree } from "@enzi/domain/product/style-import";
import { Button, Field, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, SimpleTable } from "@enzi/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useSession } from "@/src/data/session";
import { CsvImport } from "@/src/shell/csv-import";
import { PageHeader } from "@/src/shell/page-header";
import { ReadOnlyNotice } from "../../buying/read-only";
import { downloadCsv, toCsv } from "../../buying/reports/csv";
import { useProductTree } from "../product-setup/data";
import { canManageStyles } from "./access";
import { applyStyleImport, checkStyleImport } from "./import-data";

const BACK = { label: "Back to styles", href: "/stock/styles" };
const EVERY = "all";
const DATE = "A date, like 2026-12-20 or 20-12-2026 (day first).";
const RUPEES = "Rupees with at most 2 decimals and no commas, like 2499.50.";

/** Whether a fixed column must be filled, and how to write it. */
const FIXED_GUIDE: Record<string, [required: string, how: string]> = {
  code: ["Yes", "Lower-case letters, digits and single hyphens. A known code changes that style; a new code adds one."],
  name: ["Yes", "Text."],
  departmentId: ["Yes", "Division > Section > Department."],
  season: ["Yes", "Text, like SS27."],
  colours: ["Yes", "code:Name:swatch; code:Name:swatch. The swatch is optional. Colours can be added, not removed."],
  sizes: ["Yes", `${STYLE_SIZES.join(" ")}, with spaces between. Sizes can be added, not removed. Blank on a new style takes the department's.`],
  mrp: ["Yes", RUPEES],
  memberPrice: ["No", `${RUPEES} Below the MRP.`],
  cost: ["Yes", RUPEES],
  hsn: ["Yes", "A code in the tax master. Blank on a new style takes the department's."],
  status: ["Yes", `${STYLE_STATUSES.join(" or ")}. Blank on a new style is active.`],
  launchOn: ["No", DATE],
};

function guide({ key, field }: StyleColumn, tree: StyleTree, departmentId?: string): [string, string] {
  if (!field) return FIXED_GUIDE[key]!;
  const how =
    field.type === "pick" ? `One of: ${(field.options ?? []).join(", ")}.` : field.type === "number" ? "A number." : field.type === "date" ? DATE : "Text.";
  const founder = tree.fields.find((d) => d.key === key);
  if (departmentId) {
    const needed = field.required || tree.departments.find((d) => d.id === departmentId)?.requiredKeys.includes(key);
    return [needed ? "Yes" : "No", how];
  }
  if (founder?.required && founder.level.kind === "all") return ["Yes", how];
  const some = founder?.required || tree.departments.some((d) => d.requiredKeys.includes(key));
  return [some ? "For some departments" : "No", how];
}

export function ImportStylesPage() {
  const router = useRouter();
  const queries = useQueryClient();
  const { user } = useSession();
  const tree = useProductTree();
  const [department, setDepartment] = useState(EVERY);
  if (!canManageStyles(user)) return <ReadOnlyNotice back={BACK} description="Sourcing and the founder keep the styles list." />;
  if (tree.isPending) return <PageHeader eyebrow="Stock" title="Import styles" />;

  const departmentId = department === EVERY ? undefined : department;
  const columns = styleColumns(tree, departmentId);
  const departments = tree.departments
    .filter((d) => isPickable({ kind: "department", id: d.id }, tree))
    .map((d) => {
      const p = levelPath(d.id, tree)!;
      return { id: d.id, text: `${p.division.name} · ${p.section.name} · ${d.name}` };
    })
    .sort((a, b) => a.text.localeCompare(b.text));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Stock"
        title="Import styles"
        subtitle="Add or change many styles from one CSV file. You see every line before anything is saved."
        back={{ label: "Stock · Styles and sizes", href: BACK.href }}
      />
      <CsvImport
        check={checkStyleImport}
        apply={(table) => applyStyleImport(table, user.name)}
        onApplied={async () => {
          await Promise.all([queries.invalidateQueries({ queryKey: ["styles"] }), queries.invalidateQueries({ queryKey: ["activity"] })]);
          router.push(BACK.href);
        }}
      />
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Template for" htmlFor="template-department" className="w-80">
          <Select value={department} onValueChange={setDepartment}>
            <SelectTrigger id="template-department">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={EVERY}>All departments</SelectItem>
              {departments.map((d) => (
                <SelectItem key={d.id} value={d.id}>
                  {d.text}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {/* The byte-order mark makes Excel read the file as UTF-8. */}
        <Button variant="outline" onClick={() => downloadCsv("styles-template.csv", `\uFEFF${toCsv(columns.map((c) => c.heading), [])}`)}>
          Download template
        </Button>
      </div>
      <Field
        label="How to write the file"
        htmlFor="file-guide"
        hint="Save as CSV UTF-8; keep HSN as text. A column you leave out is not changed, and a blank cell clears an optional value."
      >
        <div id="file-guide">
          <SimpleTable
            caption="Columns of the styles file"
            columns={[
              { key: "column", header: "Column" },
              { key: "required", header: "Required" },
              { key: "how", header: "How to write it" },
            ]}
            rows={columns.map((c) => {
              const [required, how] = guide(c, tree, departmentId);
              return { column: c.heading, required, how };
            })}
          />
        </div>
      </Field>
    </div>
  );
}
