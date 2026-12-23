"use client";

import { fieldsFor } from "@enzi/domain/product/attributes";
import { ITC_LABELS, departmentDefaults, isPickable, levelPath } from "@enzi/domain/product/hierarchy";
import { skusOf, type Style } from "@enzi/domain/product/style";
import { Button, Card, CardContent, CardHeader, CardTitle, DataTable, EmptyState, FactCell, FactRow, Field, StatusPill, Swatch, formatINR, statusTone, toast } from "@enzi/ui";
import { stageLabel, styleStageLists, type StageDef } from "@enzi/domain/production/stages";
import Link from "next/link";
import { useState, type ComponentProps } from "react";
import { useSession } from "@/src/data/session";
import { editHref, recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { useProductTree } from "../product-setup/data";
import { techPackHooks } from "../../making/tech-packs/data";
import { imagesHooks, pictureFor, useRemovePicture, useSavePicture } from "../images/data";
import { ItemImage } from "../images/item-image";
import { canManageStyles } from "./access";
import { groupFields } from "./attribute-inputs";
import { ALL, launchText, stylesHooks } from "./data";
import { StageListsDialog } from "./stage-lists-dialog";

export function StyleDetail({ id }: { id: string }) {
  const { user } = useSession();
  const { data: style, isPending } = stylesHooks.useOne(id);
  if (isPending) return <PageHeader eyebrow="Stock" title="Style" />;
  if (!style) {
    return <EmptyState title="We could not find this style." action={<Link href="/stock/styles" className="text-sm font-medium text-primary-text underline">Back to styles</Link>} />;
  }
  return <Body style={style} manage={canManageStyles(user)} />;
}

const stageText = (s: Readonly<StageDef>) => `${stageLabel(s.name)}${s.mode === "job-work" ? " (job work)" : ""}${s.minutes === undefined ? "" : ` · ${s.minutes} min`}`;

type Row = { colour: Style["colours"][number]; codes: Record<string, { code: string; gtin?: string }> };

function PicturesCard({ style, manage }: { style: Style; manage: boolean }) {
  const images = imagesHooks.useList(ALL).data?.items ?? [];
  const save = useSavePicture();
  const remove = useRemovePicture();
  const [refusals, setRefusals] = useState<Record<string, string>>({});
  const settle = (code: string, refusal: string | null, done: string) => {
    setRefusals((r) => ({ ...r, [code]: refusal ?? "" }));
    if (!refusal) toast(done);
  };
  return (
    <Card aria-label="Pictures">
      <CardHeader>
        <CardTitle>
          <h2>Pictures</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {style.colours.map((c) => {
          const picture = pictureFor(images, style.id, c.code);
          const inputId = `picture-${c.code}`;
          return (
            <div key={c.code} className="flex flex-wrap items-center gap-4">
              <ItemImage src={picture?.src} swatch={c.swatch} alt={`${style.name} in ${c.name}`} size="md" />
              <div className="flex flex-col gap-1">
                <span className="font-semibold">{c.name}</span>
                {!picture && <span className="text-sm text-muted-foreground">No picture</span>}
              </div>
              {manage && (
                <div className="flex flex-wrap items-end gap-3">
                  <Field label={`Picture for ${c.name}`} htmlFor={inputId} error={refusals[c.code] || undefined}>
                    <input
                      id={inputId}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="text-sm"
                      onChange={(e) => {
                        const input = e.currentTarget;
                        const file = input.files?.[0];
                        if (!file) return;
                        void save(style.id, c.code, file).then((refusal) => {
                          settle(c.code, refusal, `Picture saved for ${c.name}.`);
                          input.value = "";
                        });
                      }}
                    />
                  </Field>
                  {picture && (
                    <Button variant="outline" onClick={() => void remove(style.id, c.code).then((refusal) => settle(c.code, refusal, `Picture removed for ${c.name}.`))}>
                      {`Remove the ${c.name} picture`}
                    </Button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}

function Body({ style, manage }: { style: Style; manage: boolean }) {
  const tree = useProductTree();
  const [editingStages, setEditingStages] = useState(false);
  const packs = techPackHooks.useList(ALL);
  const mine = (packs.data?.items ?? []).filter((t) => t.styleId === style.id);
  const newestFirst = (a: { version: number }, b: { version: number }) => b.version - a.version;
  const latest = mine.filter((t) => t.status === "approved").sort(newestFirst)[0] ?? [...mine].sort(newestFirst)[0];
  const waiting = tree.isPending && style.departmentId !== undefined;
  const path = style.departmentId ? levelPath(style.departmentId, tree) : null;
  const defaults = path ? departmentDefaults(path.department, path.section) : null;
  const filled = path && !waiting
    ? groupFields(
        fieldsFor(
          { divisionId: path.division.id, sectionId: path.section.id, departmentId: path.department.id, requiredKeys: path.department.requiredKeys },
          tree.fields,
          "style",
        ).filter((f) => String(style.attributes?.[f.key] ?? "").trim() !== ""),
      )
    : [];
  const skus = skusOf(style);
  const sizes = [...new Set(skus.map((s) => s.size))];
  const rows: Row[] = style.colours.map((colour) => ({
    colour,
    codes: Object.fromEntries(skus.filter((s) => s.colour.code === colour.code).map((s) => [s.size, { code: s.code, gtin: s.gtin }])),
  }));

  const columns: ComponentProps<typeof DataTable<Row>>["columns"] = [
    {
      id: "colour",
      header: "Colour",
      cell: ({ row: { original: r } }) => (
        <span className="inline-flex items-center gap-2 font-semibold">
          <Swatch color={r.colour.swatch} />
          {r.colour.name}
        </span>
      ),
    },
    ...sizes.map((size) => ({
      id: size,
      header: size,
      cell: ({ row: { original: r } }: { row: { original: Row } }) => (
        <span className="block">
          <span className="block font-mono text-[12px]">{r.codes[size]?.code}</span>
          {r.codes[size] && <span className="block font-mono text-[12px] text-muted-foreground">{r.codes[size].gtin ?? "No barcode"}</span>}
          {/* Quantities come from the stock ledger; none exists yet. */}
          <span className="block text-muted-foreground">—</span>
        </span>
      ),
    })),
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Stock · Styles and sizes"
        title={style.name}
        subtitle={`${style.code} · ${style.season} · ${style.gender}`}
        back={{ label: "Styles and sizes", href: "/stock/styles" }}
        actions={
          manage && (
            <>
              <Button asChild variant="outline">
                <Link href={`/stock/styles/new?copy=${encodeURIComponent(style.id)}`}>Copy style</Link>
              </Button>
              <Button asChild variant="outline">
                <Link href={editHref("styles", style.id)}>Edit style</Link>
              </Button>
            </>
          )
        }
      />
      <FactRow>
        <FactCell label="Status" value={<StatusPill tone={statusTone(style.status)}>{style.status === "active" ? "Active" : "Discontinued"}</StatusPill>} />
        <FactCell
          label="Department"
          value={
            waiting ? "…" : path ? `${path.division.name} · ${path.section.name} · ${path.department.name}${isPickable({ kind: "department", id: path.department.id }, tree) ? "" : " (retired)"}` : "No department"
          }
        />
        <FactCell label="Category" value={<span className="capitalize">{style.category}</span>} />
        <FactCell label="MRP" value={formatINR(style.mrp)} />
        <FactCell label="Member price" value={style.memberPrice === undefined ? "None" : formatINR(style.memberPrice)} />
        <FactCell label="Launch" value={style.launchOn ? launchText(style.launchOn) : "On sale"} />
        <FactCell label="Cost" value={formatINR(style.cost)} />
        <FactCell label="HSN" value={style.hsn} />
        {defaults && <FactCell label="ITC eligibility" value={ITC_LABELS[defaults.itc]} />}
        {defaults && <FactCell label="Unit" value={defaults.unit} />}
        <FactCell label="SKUs" value={skus.length} />
      </FactRow>
      <FactRow>
        <FactCell
          label="Tech pack and cost"
          value={
            latest ? (
              <Link href={recordHref("tech-packs", latest.id)} className="text-primary-text underline">
                {latest.number} v{latest.version}
              </Link>
            ) : packs.isPending ? (
              "…"
            ) : (
              "No tech pack yet"
            )
          }
        />
      </FactRow>
      {filled.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Details</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {filled.map((g) => (
              <section key={g.group}>
                <h3 className="mb-2 text-sm font-medium text-muted-foreground">{g.group}</h3>
                <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
                  {g.fields.map((f) => (
                    <div key={f.key}>
                      <dt className="text-xs text-muted-foreground">{f.label}</dt>
                      <dd className="m-0 text-sm">{String(style.attributes?.[f.key])}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>
            <h2>Stages</h2>
          </CardTitle>
          {manage && (
            <Button variant="outline" onClick={() => setEditingStages(true)}>
              Edit stage lists
            </Button>
          )}
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {styleStageLists(style).map((l) => (
            <p key={l.key} className="m-0 text-sm">
              {l.name}: {l.stages.map(stageText).join(" → ")}
            </p>
          ))}
        </CardContent>
      </Card>
      <PicturesCard style={style} manage={manage} />
      {editingStages && <StageListsDialog style={style} onClose={() => setEditingStages(false)} />}
      <DataTable data={rows} columns={columns} caption={`${style.colours.length} colours × ${sizes.length} sizes`} emptyText="This style has no colours." />
    </div>
  );
}
