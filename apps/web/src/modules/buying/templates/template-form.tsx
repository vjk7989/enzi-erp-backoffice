"use client";

import { UOMS } from "@enzi/domain";
import { editTemplate, isTemplateEditable, PoTemplateInputSchema, type PoTemplate } from "@enzi/domain/procurement/po-template";
import { Button, EmptyState, Field, FieldError, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Skeleton, Textarea, toast } from "@enzi/ui";
import { Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { useSession } from "@/src/data/session";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { useMasters } from "../masters";
import { ReadOnlyNotice } from "../read-only";
import { canManageTemplates } from "./access";
import { templateHooks } from "./data";

type Uom = (typeof UOMS)[number];
type LineForm = { id: string; materialId: string; qty: string; uom: Uom; rate: string };
const CURRENCIES = ["INR", "USD", "EUR", "CNY", "SGD"];
const ANY = "any";
const blankLine = (): LineForm => ({ id: crypto.randomUUID(), materialId: "", qty: "", uom: "m", rate: "" });
const BACK = { label: "Back to templates", href: "/buying/templates" };

export function TemplateForm({ id }: { id?: string }) {
  const { user } = useSession();
  const m = useMasters();
  const { data: existing, isPending } = templateHooks.useOne(id);
  if (!canManageTemplates(user)) return <ReadOnlyNotice back={BACK} description="Sourcing and the founder keep the PO templates." />;
  if (m.loading || (id && isPending)) return <Skeleton className="h-64 w-full" aria-busy />;
  if (id && !existing) return <EmptyState title="We could not find this template." action={<Link href={BACK.href} className="text-sm font-medium text-primary-text underline">{BACK.label}</Link>} />;
  if (existing && !isTemplateEditable(existing)) {
    return <EmptyState title={`This template is ${existing.status === "archived" ? "archived" : "waiting for approval"}, so it can't be changed.`} action={<Link href={recordHref("templates", existing.id)} className="text-sm font-medium text-primary-text underline">Back to the template</Link>} />;
  }
  return <FormBody existing={existing ?? undefined} />;
}

function FormBody({ existing }: { existing?: PoTemplate }) {
  const router = useRouter();
  const { user } = useSession();
  const m = useMasters();
  const create = templateHooks.useCreate();
  const update = templateHooks.useUpdate();
  const [name, setName] = useState(existing?.name ?? "");
  const [supplierId, setSupplierId] = useState(existing?.supplierId ?? ANY);
  const [companyId, setCompanyId] = useState(existing?.companyId ?? "co-in");
  const [currency, setCurrency] = useState(existing?.currency ?? "INR");
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const [lines, setLines] = useState<LineForm[]>(
    existing ? existing.lines.map((l) => ({ id: l.id, materialId: l.materialId, qty: String(l.qty), uom: l.uom, rate: l.rate === undefined ? "" : String(l.rate) })) : [blankLine()],
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const setLine = (i: number, patch: Partial<LineForm>) => setLines((s) => s.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  const pickSupplier = (v: string) => {
    setSupplierId(v);
    const s = m.supplier(v);
    if (s) setCurrency(s.currency);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const input = {
      name: name.trim(),
      supplierId: supplierId === ANY ? undefined : supplierId,
      companyId,
      currency,
      notes: notes.trim(),
      lines: lines.map((l) => ({ id: l.id, materialId: l.materialId, qty: l.qty.trim() === "" ? NaN : Number(l.qty), uom: l.uom, rate: l.rate.trim() === "" ? undefined : Number(l.rate) })),
    };
    const parsed = PoTemplateInputSchema.safeParse(input);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path.join(".");
        next[key] ??= issue.code === "invalid_type" ? "Fill this in." : issue.message;
      }
      setErrors(next);
      toast("A few fields need another look before this can be saved.");
      return;
    }
    setErrors({});
    const now = new Date().toISOString();
    if (existing) {
      const next = editTemplate(existing, parsed.data, user.name, now);
      await update.mutateAsync({ id: existing.id, patch: { ...parsed.data, status: next.status, history: next.history } });
      toast(existing.status === "approved" ? "Saved. It needs approval again." : "The template is saved.");
      router.push(recordHref("templates", existing.id));
    } else {
      const row = await create.mutateAsync({ ...parsed.data, status: "draft", history: [{ at: now, by: user.name, text: "Created the template" }] });
      toast("The template is saved as a draft.");
      router.push(recordHref("templates", row.id));
    }
  };

  const back = existing ? recordHref("templates", existing.id) : "/buying/templates";
  const err = (k: string) => errors[k];

  return (
    <form onSubmit={submit} noValidate className="flex max-w-4xl flex-col gap-6">
      <PageHeader
        eyebrow="Buying"
        title={existing ? `Edit ${existing.name}` : "New PO template"}
        subtitle={existing?.status === "approved" ? "Saving a change sends it back for approval." : "A template is saved as a draft until it is approved."}
        back={{ label: existing ? existing.name : "Buying · PO templates", href: back }}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Template name" htmlFor="tpl-name" error={err("name")} className="sm:col-span-2">
          <Input id="tpl-name" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Supplier" htmlFor="tpl-supplier" hint="Leave on any supplier to choose one when the order is raised.">
          <Select value={supplierId} onValueChange={pickSupplier}>
            <SelectTrigger id="tpl-supplier">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>Any supplier</SelectItem>
              {m.suppliers.map((s) => (
                <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Buying company" htmlFor="tpl-company" error={err("companyId")}>
          <Select value={companyId} onValueChange={setCompanyId}>
            <SelectTrigger id="tpl-company">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {m.companies.map((c) => (
                <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Currency" htmlFor="tpl-currency">
          <Select value={currency} onValueChange={setCurrency}>
            <SelectTrigger id="tpl-currency">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CURRENCIES.map((c) => (
                <SelectItem key={c} value={c}>{c}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>
      <section className="flex flex-col gap-3" aria-labelledby="tpl-lines-title">
        <h2 id="tpl-lines-title" className="font-display text-base font-semibold">What it orders</h2>
        {err("lines") ? <FieldError>{err("lines")}</FieldError> : null}
        {lines.map((l, i) => (
          <div key={l.id} className="grid gap-2 md:grid-cols-[2fr_1fr_5rem_1fr_auto]">
            <div>
              <Select
                value={l.materialId}
                onValueChange={(v) => setLine(i, { materialId: v, uom: m.material(v)?.uom ?? l.uom })}
              >
                <SelectTrigger aria-label={`Material, line ${i + 1}`}>
                  <SelectValue placeholder="Choose a material" />
                </SelectTrigger>
                <SelectContent>
                  {m.materials.map((x) => (
                    <SelectItem key={x.id} value={x.id}>{x.code} · {m.materialLabel(x.id)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {err(`lines.${i}.materialId`) ? <FieldError>{err(`lines.${i}.materialId`)}</FieldError> : null}
            </div>
            <div>
              <Input aria-label={`Quantity, line ${i + 1}`} placeholder="Quantity" inputMode="decimal" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} />
              {err(`lines.${i}.qty`) ? <FieldError>{err(`lines.${i}.qty`)}</FieldError> : null}
            </div>
            <Select value={l.uom} onValueChange={(v) => setLine(i, { uom: v as Uom })}>
              <SelectTrigger aria-label={`Unit, line ${i + 1}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {UOMS.map((u) => (
                  <SelectItem key={u} value={u}>{u}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div>
              <Input aria-label={`Rate, line ${i + 1}`} placeholder="Rate (optional)" inputMode="decimal" value={l.rate} onChange={(e) => setLine(i, { rate: e.target.value })} />
              {err(`lines.${i}.rate`) ? <FieldError>{err(`lines.${i}.rate`)}</FieldError> : null}
            </div>
            <Button type="button" variant="destructive" size="sm" disabled={lines.length === 1} onClick={() => setLines((s) => s.filter((_, j) => j !== i))}>
              <Trash2 aria-hidden /> Remove line {i + 1}
            </Button>
          </div>
        ))}
        <div>
          <Button type="button" variant="outline" onClick={() => setLines((s) => [...s, blankLine()])}>
            <Plus aria-hidden /> Add a line
          </Button>
        </div>
      </section>
      <Field label="Notes" htmlFor="tpl-notes">
        <Textarea id="tpl-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      <div className="flex gap-2">
        <Button type="submit">Save template</Button>
        <Button variant="outline" asChild>
          <Link href={back}>Cancel</Link>
        </Button>
      </div>
    </form>
  );
}
