"use client";

import { nextNumber } from "@enzi/domain";
import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";
import {
  Button,
  Card,
  CardContent,
  EmptyState,
  Field,
  FieldError,
  FieldHint,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Textarea,
  formatDate,
  formatQty,
  toast,
} from "@enzi/ui";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { localToday } from "@enzi/domain/dates";
import { ALL_ROWS, poHooks } from "../purchase-orders/data";
import { canReceive, lineMaxReceivable, withinTolerance, type PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import { materialLabel } from "../purchase-orders/format";
import { useMasters } from "../masters";
import { receiptHooks, usePostReceipt } from "./data";
import { canPostReceipt, receiptLinesFromPo, receiptProblems, ReceiptSchema } from "@enzi/domain/procurement/receipt";
import { recordHref } from "@/src/shell/links";

const InputSchema = ReceiptSchema.omit({ id: true, createdAt: true, updatedAt: true });

export function ReceiptForm() {
  const params = useSearchParams();
  const { user } = useSession();
  const { data, isLoading } = poHooks.useList(ALL_ROWS);
  const [chosen, setChosen] = useState("");
  const back = { label: "Buying · Receipts", href: "/buying/receipts" };

  if (!canPostReceipt(user)) {
    return (
      <EmptyState
        title="You can view this but not change it."
        description="Only warehouse, sourcing or the founder can record a delivery."
        action={
          <Button asChild variant="outline">
            <Link href={back.href}>Back to receipts</Link>
          </Button>
        }
      />
    );
  }
  if (isLoading) return <Skeleton className="h-64 w-full" aria-busy />;

  const poId = params.get("po") ?? chosen;
  const all = data?.items ?? [];
  const po = all.find((p) => p.id === poId);
  const receivable = all.filter(canReceive);

  if (poId && (!po || !canReceive(po))) {
    return (
      <EmptyState
        title={po ? `${po.number} is ${po.status.replace("-", " ")}, so it cannot take a delivery.` : "We can't find that purchase order."}
        action={
          <Button asChild variant="outline">
            <Link href={back.href}>Back to receipts</Link>
          </Button>
        }
      />
    );
  }

  if (!po) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader eyebrow="Buying" title="Which order did the delivery come against?" back={back} />
        <Card>
          <CardContent className="max-w-md">
            <Field label="Purchase order" htmlFor="rc-po">
              <Select value={chosen} onValueChange={setChosen}>
                <SelectTrigger id="rc-po">
                  <SelectValue placeholder="Choose an order that is on its way" />
                </SelectTrigger>
                <SelectContent>
                  {receivable.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.number} · {p.purpose || "No purpose noted"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </CardContent>
        </Card>
      </div>
    );
  }
  return <FormBody key={po.id} po={po} />;
}

function FormBody({ po }: { po: PurchaseOrder }) {
  const router = useRouter();
  const { user } = useSession();
  const m = useMasters();
  const { data: existing } = receiptHooks.useList({ pageSize: 500 });
  const create = receiptHooks.useCreate();
  const post = usePostReceipt();

  const open = receiptLinesFromPo(po);
  const [qtys, setQtys] = useState<string[]>(() => open.map((l) => String(l.qty)));
  const [locationId, setLocationId] = useState(po.deliverToId);
  const [receivedOn, setReceivedOn] = useState(localToday());
  const [notes, setNotes] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [lineErrors, setLineErrors] = useState<Record<number, string>>({});
  const [saving, setSaving] = useState(false);

  const supplier = m.supplier(po.supplierId);
  const poLineOf = (id: string) => po.lines.find((l) => l.id === id)!;

  const submit = async (andPost: boolean) => {
    const now = new Date().toISOString();
    const lines = open.map((l, i) => ({ ...l, qty: qtys[i].trim() === "" ? NaN : Number(qtys[i]) }));
    const draft = {
      number: nextNumber("GRN", (existing?.items ?? []).map((r) => r.number)),
      status: "draft" as const,
      poId: po.id,
      locationId,
      receivedOn,
      receivedBy: user.name,
      notes,
      lines,
      history: [{ at: now, by: user.name, text: `Started against ${po.number}` }],
    };
    const perLine: Record<number, string> = {};
    lines.forEach((l, i) => {
      if (!Number.isFinite(l.qty) || l.qty < 0) perLine[i] = "Enter a quantity of zero or more.";
      else if (!withinTolerance(poLineOf(l.poLineId), l.qty))
        perLine[i] = `That is more than the ${formatQty(lineMaxReceivable(poLineOf(l.poLineId)) - poLineOf(l.poLineId).receivedQty, l.uom)} this line can still take.`;
    });
    const parsed = InputSchema.safeParse(draft);
    const messages = [
      ...(parsed.success ? [] : parsed.error.issues.filter((i) => i.path[0] !== "lines").map((i) => i.message)),
      ...(Object.keys(perLine).length === 0 ? receiptProblems(draft, po, user) : []),
    ];
    setLineErrors(perLine);
    setErrors(messages);
    if (messages.length > 0 || Object.keys(perLine).length > 0) {
      toast("This delivery can't be saved yet. The problems are shown on the page.");
      return;
    }
    setSaving(true);
    try {
      const created = await create.mutateAsync(draft);
      if (andPost) {
        const out = await post.mutateAsync(created.id);
        toast(`${out.receipt.number} posted. ${out.po.number} is now ${out.po.status.replace("-", " ")}.`);
      } else {
        toast(`${created.number} saved as a draft.`);
      }
      router.push(recordHref("receipts", created.id));
    } catch (e) {
      toast(e instanceof Error ? e.message : "That did not save. Try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={po.number}
        title={`Record what arrived from ${supplier?.name ?? "the supplier"}`}
        subtitle="Quantities start at what is still owed. Change them to what was actually counted."
        back={{ label: "Buying · Receipts", href: "/buying/receipts" }}
      />
      {errors.length > 0 ? (
        <div className="flex flex-col gap-1">
          {errors.map((e) => (
            <FieldError key={e}>{e}</FieldError>
          ))}
        </div>
      ) : null}
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <Card>
          <CardContent className="flex flex-col gap-4">
            {open.map((l, i) => {
              const pl = poLineOf(l.poLineId);
              return (
                <div key={l.poLineId} className="grid gap-2 md:grid-cols-[2fr_1fr] md:items-start">
                  <div className="flex flex-col">
                    <span className="font-semibold">{materialLabel(m.material(l.materialId))}</span>
                    <span className="text-xs text-muted-foreground">
                      Ordered {formatQty(pl.qty, pl.uom)} · received so far {formatQty(pl.receivedQty, pl.uom)} · due {formatDate(pl.dueDate)}
                    </span>
                  </div>
                  <Field
                    label={`Quantity received, line ${i + 1}`}
                    htmlFor={`rc-qty-${i}`}
                    error={lineErrors[i]}
                    hint={`Up to ${formatQty(Math.round((lineMaxReceivable(pl) - pl.receivedQty) * 100) / 100, pl.uom)} with ${pl.tolerancePct}% tolerance.`}
                  >
                    <Input
                      id={`rc-qty-${i}`}
                      inputMode="decimal"
                      value={qtys[i]}
                      onChange={(e) => setQtys((q) => q.map((v, j) => (j === i ? e.target.value : v)))}
                    />
                  </Field>
                </div>
              );
            })}
          </CardContent>
        </Card>
        <aside className="flex flex-col gap-4 self-start">
          <Card>
            <CardContent className="flex flex-col gap-4">
              <Field label="Received at" htmlFor="rc-location">
                <Select value={locationId} onValueChange={setLocationId}>
                  <SelectTrigger id="rc-location">
                    <SelectValue placeholder="Choose a place" />
                  </SelectTrigger>
                  <SelectContent>
                    {m.locations.map((l) => (
                      <SelectItem key={l.id} value={l.id}>
                        {l.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Date it arrived" htmlFor="rc-date">
                <Input id="rc-date" type="date" value={receivedOn} onChange={(e) => setReceivedOn(e.target.value)} />
              </Field>
              <Field label="Notes" htmlFor="rc-notes">
                <Textarea id="rc-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
              </Field>
              <FieldHint>Every line starts as awaiting inspection.</FieldHint>
            </CardContent>
          </Card>
          <div className="flex flex-col gap-2">
            <Button loading={saving} onClick={() => void submit(true)}>
              Post this receipt
            </Button>
            <Button variant="outline" loading={saving} onClick={() => void submit(false)}>
              Save as draft
            </Button>
            <Button variant="ghost" asChild>
              <Link href={recordHref("purchase-orders", po.id)}>Leave without saving</Link>
            </Button>
          </div>
        </aside>
      </div>
    </div>
  );
}
