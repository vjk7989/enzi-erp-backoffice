"use client";

import { bundleMoney, bundleMrp, type Bundle } from "@enzi/domain/product/bundle";
import { skusOf, type Style } from "@enzi/domain/product/style";
import { findSkuByScan } from "@enzi/domain/warehouse/scan";
import { Button, Field, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, toast } from "@enzi/ui";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { z } from "zod";
import { useSession } from "@/src/data/session";
import { FormScreen } from "@/src/shell/form-screen";
import { RecordGate } from "@/src/shell/record-gate";
import { useZodForm } from "@/src/shell/use-zod-form";
import { canManageStyles } from "../styles/access";
import { ALL, skuLabel, stylesHooks } from "../styles/data";
import { bundleHooks, bundleHref, useSaveBundle } from "./data";

const FormSchema = z.object({ code: z.string(), name: z.string(), price: z.number(), status: z.enum(["active", "discontinued"]) });
const BACK = { label: "Back to bundles", href: "/stock/bundles" };

/** The field a refusal sentence belongs under. */
const fieldOf = (problem: string) =>
  problem.startsWith("Enter a name")
    ? "name"
    : problem.startsWith("Use BND-") || problem.startsWith("Another bundle")
      ? "code"
      : problem.includes("bundle price")
        ? "price"
        : "items";

export function BundleForm({ id }: { id?: string }) {
  const { user } = useSession();
  const { data: existing, isPending } = bundleHooks.useOne(id);
  const styles = stylesHooks.useList(ALL);
  return (
    <RecordGate
      allowed={canManageStyles(user)}
      id={id}
      isPending={isPending || styles.isPending}
      record={existing}
      noun="bundle"
      back={BACK}
      loading={{ eyebrow: "Stock", title: "Edit bundle" }}
    >
      {(record) => <FormBody existing={record} styles={styles.data?.items ?? []} />}
    </RecordGate>
  );
}

function FormBody({ existing, styles }: { existing?: Bundle; styles: Style[] }) {
  const router = useRouter();
  const save = useSaveBundle();
  const f = useZodForm(FormSchema, {
    code: existing?.code ?? "",
    name: existing?.name ?? "",
    price: existing?.price.toString() ?? "",
    status: existing?.status ?? ("active" as Bundle["status"]),
  });
  const allSkus = styles.flatMap(skusOf);
  const activeSkus = styles.filter((s) => s.status === "active").flatMap(skusOf);
  const [items, setItems] = useState(() =>
    (existing?.skuIds ?? ["", ""]).map((skuId, key) => ({ key, code: allSkus.find((s) => s.id === skuId)?.code ?? skuId })),
  );
  const nextKey = useRef(items.length);

  const rows = items.map((item) => ({ ...item, sku: findSkuByScan(item.code, activeSkus) }));
  const mrp = bundleMrp(rows.flatMap((r) => (r.sku ? [r.sku.id] : [])), styles);

  const submit = async () => {
    const data = f.parse((v) => ({ ...v, price: Number(v.price) || 0 }));
    if (!data) return;
    const result = await save({
      ...data,
      id: existing?.id,
      // A code that names no active SKU goes through as typed, so the refusal can quote it.
      skuIds: rows.filter((r) => r.code.trim()).map((r) => r.sku?.id ?? r.code.trim()),
    });
    if (!result.ok) {
      const next: Record<string, string> = {};
      for (const p of result.problems) next[fieldOf(p)] = next[fieldOf(p)] ? `${next[fieldOf(p)]} ${p}` : p;
      f.setErrors(next);
      return;
    }
    toast(`Bundle ${result.bundle.code} saved.`);
    router.push(bundleHref(result.bundle.id));
  };

  return (
    <FormScreen
      eyebrow="Stock"
      title={existing ? "Edit bundle" : "New bundle"}
      back={BACK}
      onSubmit={submit}
      submitLabel="Save bundle"
      cancelHref={existing ? bundleHref(existing.id) : BACK.href}
    >
      <Field label="Code" htmlFor="b-code" error={f.errors.code}>
        <Input id="b-code" {...f.field("code")} />
      </Field>
      <Field label="Name" htmlFor="b-name" error={f.errors.name}>
        <Input id="b-name" {...f.field("name")} />
      </Field>
      <Field label="Price (₹)" htmlFor="b-price" error={f.errors.price}>
        <Input id="b-price" inputMode="decimal" {...f.field("price")} />
      </Field>
      <Field label="Status" htmlFor="b-status">
        <Select value={f.values.status} onValueChange={(v) => f.set("status", v as Bundle["status"])}>
          <SelectTrigger id="b-status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="active">Active</SelectItem>
            <SelectItem value="discontinued">Discontinued</SelectItem>
          </SelectContent>
        </Select>
      </Field>
      <div className="flex flex-col gap-4">
        {rows.map((row, i) => (
          <div key={row.key} className="flex flex-wrap items-end gap-4">
            <Field label="Item code" htmlFor={`b-item-${row.key}`}>
              <Input
                id={`b-item-${row.key}`}
                value={row.code}
                onChange={(e) => setItems(items.map((x) => (x.key === row.key ? { ...x, code: e.target.value } : x)))}
              />
            </Field>
            <span className="text-sm text-muted-foreground">
              {row.sku ? `${skuLabel(row.sku.id, styles)} · MRP ${bundleMoney(bundleMrp([row.sku.id], styles))}` : ""}
            </span>
            <Button type="button" variant="outline" onClick={() => setItems(items.filter((x) => x.key !== row.key))}>
              Remove {row.sku ? skuLabel(row.sku.id, styles) : `item ${i + 1}`}
            </Button>
          </div>
        ))}
        {f.errors.items && (
          <p role="alert" className="text-sm text-destructive">
            {f.errors.items}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <Button type="button" variant="outline" onClick={() => setItems([...items, { key: nextKey.current++, code: "" }])}>
            Add an item
          </Button>
          <p className="text-sm font-medium">MRP of items {bundleMoney(mrp)}</p>
        </div>
      </div>
    </FormScreen>
  );
}
