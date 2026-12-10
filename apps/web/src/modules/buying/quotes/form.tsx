"use client";

import {
  Button,
  Card,
  CardContent,
  Field,
  FieldError,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  toast,
} from "@enzi/ui";
import { nextNumber, UOMS, type EntityInput } from "@enzi/domain";
import { Plus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { PageHeader } from "@/src/shell/page-header";

import { can as canDo } from "@/src/data/permissions";
import { useActor } from "../requisitions/ctx";
import { ViewOnly } from "../requisitions/shared";
import { requisitionHooks } from "../requisitions/data";
import { historyEntry, transitionRequisition, type Requisition } from "@enzi/domain/procurement/requisition";
import { RfqSchema, sendRfq, type Rfq } from "@enzi/domain/procurement/quote-request";
import { localToday } from "@enzi/domain/dates";
import { useMasters } from "../masters";
import { quoteHooks, quoteRepo } from "./data";
import { recordHref } from "@/src/shell/links";

const FREE_TEXT = "free-text";
type Row = { key: number; material: string; text: string; qty: string; uom: (typeof UOMS)[number] };

const fromRequisition = (r: Requisition): Row[] =>
  r.lines.map((l, i) => ({ key: i + 1, material: l.materialId ?? "", text: l.materialId ? "" : l.description, qty: String(l.qty), uom: l.uom }));

function QuoteFormBody({ fromRequisition: reqId }: { fromRequisition?: string }) {
  const req = requisitionHooks.useOne(reqId);
  if (reqId && req.isPending) return <Skeleton className="h-40 w-full" />;
  return <Inner requisition={req.data ?? undefined} />;
}

function Inner({ requisition }: { requisition?: Requisition }) {
  const { materialLabel, materials, suppliers } = useMasters();
  const router = useRouter();
  const { user, ctx } = useActor();
  const create = quoteHooks.useCreate();
  const updateReq = requisitionHooks.useUpdate();
  const [title, setTitle] = useState(requisition?.reason ?? "");
  const [dueDate, setDueDate] = useState(() => {
    const week = new Date();
    week.setDate(week.getDate() + 7);
    return localToday(week); // a week from today, in local time
  });
  const [picked, setPicked] = useState<string[]>([]);
  const [rows, setRows] = useState<Row[]>(
    requisition ? fromRequisition(requisition) : [{ key: 1, material: "", text: "", qty: "", uom: "m" }],
  );
  const [errors, setErrors] = useState<Record<string, string>>({});

  const patchRow = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  // A quote request can only start from an approved requisition that has not been used yet.
  const blocked = requisition
    ? requisition.status === "converted"
      ? "This requisition is already converted."
      : requisition.status !== "approved"
        ? "This requisition is not approved yet."
        : null
    : null;

  const save = async (send: boolean) => {
    if (blocked) {
      toast(blocked);
      return;
    }
    const c = ctx();
    const existing = (await quoteRepo.list({ pageSize: 10_000 })).items.map((x) => x.number);
    const draft: EntityInput<Rfq> = {
      number: nextNumber("RFQ", existing),
      ...(requisition ? { requisitionId: requisition.id } : {}),
      title,
      dueDate,
      supplierIds: picked,
      lines: rows.map((r, i) => ({
        id: `l${i + 1}`,
        ...(r.material ? { materialId: r.material } : {}),
        description: r.material ? materialLabel(r.material) : r.text,
        qty: Number(r.qty),
        uom: r.uom,
      })),
      quotes: [],
      status: "draft",
      history: [historyEntry(c, `${user.name} started the request.`)],
    };
    const check = RfqSchema.safeParse({ ...draft, id: "new", createdAt: c.at, updatedAt: c.at });
    if (!check.success) {
      setErrors(Object.fromEntries(check.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    let input = draft;
    if (send) {
      const r = sendRfq({ ...draft, id: "new", createdAt: c.at, updatedAt: c.at }, c);
      if (!r.ok) {
        setErrors({ supplierIds: r.error });
        return;
      }
      input = { ...draft, ...r.patch };
    }
    const made = await create.mutateAsync(input);
    if (requisition) {
      const moved = transitionRequisition(requisition, "converted", ctx(), { via: `quote request ${made.number}` });
      if (moved.ok) await updateReq.mutateAsync({ id: requisition.id, patch: moved.patch });
      else toast(moved.error);
    }
    toast(send ? `${made.number} is sent to ${picked.length} ${picked.length === 1 ? "supplier" : "suppliers"}.` : `${made.number} is saved as a draft.`);
    router.push(recordHref("quotes", made.id));
  };

  return (
    <>
      <PageHeader
        eyebrow="Buying"
        title="What should suppliers quote for?"
        subtitle={requisition ? `Filled in from ${requisition.number}. Choose who to ask and by when.` : "List what you need and choose who to ask."}
        back={{ label: "Quotes", href: "/buying/quotes" }}
      />
      <Card className="mt-6 max-w-3xl">
        <CardContent className="flex flex-col gap-5">
          <Field label="What are you asking for?" htmlFor="rfq-title" error={errors.title}>
            <Input id="rfq-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="French terry for the hoodie run" />
          </Field>
          <Field label="Answer by" htmlFor="rfq-due" error={errors.dueDate}>
            <Input id="rfq-due" type="date" min={localToday()} value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="max-w-48" />
          </Field>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-[13px] font-semibold">Who should we ask?</legend>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1">
              {suppliers.map((s) => (
                <label key={s.id} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={picked.includes(s.id)}
                    onChange={(e) => setPicked((p) => (e.target.checked ? [...p, s.id] : p.filter((x) => x !== s.id)))}
                  />
                  {s.name} <span className="text-muted-foreground">· {s.currency}</span>
                </label>
              ))}
            </div>
            {errors.supplierIds && <FieldError>{errors.supplierIds}</FieldError>}
          </fieldset>
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-1 text-[13px] font-semibold">What you need</legend>
            {errors.lines && <FieldError>{errors.lines}</FieldError>}
            {rows.map((r, i) => (
              <div key={r.key} className="grid grid-cols-[1fr_6rem_6rem_auto] items-end gap-2">
                <div className="flex flex-col gap-2">
                  <Field label={`Item ${i + 1}`} htmlFor={`rfq-material-${r.key}`}>
                    <Select value={r.material || FREE_TEXT} onValueChange={(v) => patchRow(r.key, { material: v === FREE_TEXT ? "" : v })}>
                      <SelectTrigger id={`rfq-material-${r.key}`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={FREE_TEXT}>Something else, described in words</SelectItem>
                        {materials.map((m) => (
                          <SelectItem key={m.id} value={m.id}>
                            {materialLabel(m.id)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                  {!r.material && (
                    <Input aria-label={`Describe item ${i + 1}`} value={r.text} onChange={(e) => patchRow(r.key, { text: e.target.value })} />
                  )}
                </div>
                <Field label="Quantity" htmlFor={`rfq-qty-${r.key}`}>
                  <Input id={`rfq-qty-${r.key}`} inputMode="decimal" value={r.qty} onChange={(e) => patchRow(r.key, { qty: e.target.value })} className="font-mono" />
                </Field>
                <Field label="Unit" htmlFor={`rfq-uom-${r.key}`}>
                  <Select value={r.uom} onValueChange={(v) => patchRow(r.key, { uom: v as Row["uom"] })}>
                    <SelectTrigger id={`rfq-uom-${r.key}`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {UOMS.map((u) => (
                        <SelectItem key={u} value={u}>
                          {u}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Button variant="ghost" size="icon" aria-label={`Remove item ${i + 1}`} disabled={rows.length === 1} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}>
                  <X aria-hidden strokeWidth={1.75} />
                </Button>
              </div>
            ))}
            <Button variant="link" className="self-start" onClick={() => setRows((rs) => [...rs, { key: Math.max(...rs.map((r) => r.key)) + 1, material: "", text: "", qty: "", uom: "m" }])}>
              <Plus aria-hidden strokeWidth={1.75} />
              Add another item
            </Button>
          </fieldset>
          {blocked && <FieldError>{blocked}</FieldError>}
          <div className="flex gap-2">
            <Button loading={create.isPending} disabled={Boolean(blocked)} onClick={() => void save(true)}>
              Send to the chosen suppliers
            </Button>
            <Button variant="outline" disabled={create.isPending} onClick={() => void save(false)}>
              Save as a draft
            </Button>
          </div>
        </CardContent>
      </Card>
    </>
  );
}

/** Anyone who can ask for materials may draft a request (sending still needs quote.manage); everyone else sees the page read-only. */
export function QuoteForm(props: { fromRequisition?: string }) {
  const { user } = useActor();
  if (!canDo(user, "quote.manage") && !canDo(user, "requisition.raise")) return <ViewOnly backHref="/buying/quotes" backLabel="Quotes" />;
  // Turning a requisition into a quote request converts it, which takes the same permission as approving it.
  if (props.fromRequisition && !canDo(user, "requisition.approve")) {
    return (
      <ViewOnly
        backHref="/buying/quotes"
        backLabel="Quotes"
        description="Only someone who can approve requisitions can turn this one into a quote request."
      />
    );
  }
  return <QuoteFormBody {...props} />;
}
