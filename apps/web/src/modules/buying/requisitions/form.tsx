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
  toast,
} from "@enzi/ui";
import { Plus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { PageHeader } from "@/src/shell/page-header";
import { nextNumber, ValidationError } from "@enzi/domain";

import { can as canDo } from "@/src/data/permissions";
import { useActor } from "./ctx";
import { ViewOnly } from "./shared";
import { requisitionHooks, requisitionRepo } from "./data";
import { historyEntry, RequisitionSchema, type RequisitionLine } from "@enzi/domain/procurement/requisition";
import { localToday } from "@enzi/domain/dates";
import { useMasters } from "../masters";
import { recordHref } from "@/src/shell/links";

const FREE_TEXT = "free-text";
type Row = { key: number; material: string; text: string; qty: string; uom: RequisitionLine["uom"] };
const blank = (key: number): Row => ({ key, material: "", text: "", qty: "", uom: "m" });

function RequisitionFormBody() {
  const { materialLabel, materials } = useMasters();
  const router = useRouter();
  const { user, ctx } = useActor();
  const create = requisitionHooks.useCreate();
  const [reason, setReason] = useState("");
  const [neededBy, setNeededBy] = useState("");
  const [rows, setRows] = useState<Row[]>([blank(1)]);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const patchRow = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const save = async (submit: boolean) => {
    const lines = rows.map((r) => {
      const m = materials.find((x) => x.id === r.material);
      return {
        ...(m ? { materialId: m.id } : {}),
        description: m ? materialLabel(m.id) : r.text,
        qty: Number(r.qty),
        uom: r.uom,
      };
    });
    const when = ctx().at;
    const existing = (await requisitionRepo.list({ pageSize: 10_000 })).items.map((x) => x.number);
    const draft = {
      number: nextNumber("REQ", existing),
      requestedBy: user.id,
      reason,
      neededBy,
      lines,
      status: submit ? ("submitted" as const) : ("draft" as const),
      history: [
        historyEntry(ctx(), `${user.name} started the requisition.`),
        ...(submit ? [historyEntry(ctx(), `${user.name} submitted the requisition for approval.`)] : []),
      ],
    };
    const check = RequisitionSchema.safeParse({ ...draft, id: "new", createdAt: when, updatedAt: when });
    const found: Record<string, string> = {};
    if (!check.success) for (const i of check.error.issues) found[i.path.join(".")] ??= i.message;
    if (neededBy && neededBy < localToday()) found.neededBy = "Pick today or a later date.";
    if (Object.keys(found).length > 0) {
      setErrors(found);
      return;
    }
    try {
      const made = await create.mutateAsync(draft);
      toast(submit ? `${made.number} is with sourcing for approval.` : `${made.number} is saved as a draft.`);
      router.push(recordHref("requisitions", made.id));
    } catch (e) {
      setErrors({ form: e instanceof ValidationError ? Object.values(e.fieldErrors).flat().join(" · ") : "That could not be saved. Try again." });
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="Buying"
        title="What does ENZI need?"
        subtitle="Say what it is for and list what you need. Sourcing approves it, then asks suppliers or raises the order."
        back={{ label: "Requisitions", href: "/buying/requisitions" }}
      />
      <Card className="mt-6 max-w-3xl">
        <CardContent className="flex flex-col gap-5">
          <Field label="What is this for?" htmlFor="req-reason" error={errors.reason}>
            <Input id="req-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Core jersey for the autumn restock" />
          </Field>
          <Field label="Needed by" htmlFor="req-needed" error={errors.neededBy}>
            <Input id="req-needed" type="date" min={localToday()} value={neededBy} onChange={(e) => setNeededBy(e.target.value)} className="max-w-48" />
          </Field>
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-1 text-[13px] font-semibold">What you need</legend>
            {rows.map((r, i) => (
              <div key={r.key} className="grid grid-cols-[1fr_6rem_6rem_auto] items-end gap-2">
                <div className="flex flex-col gap-2">
                  <Field label={`Item ${i + 1}`} htmlFor={`req-material-${r.key}`} error={errors[`lines.${i}.description`]}>
                    <Select value={r.material || FREE_TEXT} onValueChange={(v) => patchRow(r.key, { material: v === FREE_TEXT ? "" : v })}>
                      <SelectTrigger id={`req-material-${r.key}`}>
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
                    <Input aria-label={`Describe item ${i + 1}`} value={r.text} onChange={(e) => patchRow(r.key, { text: e.target.value })} placeholder="Brass buttons, 15 mm" />
                  )}
                </div>
                <Field label="Quantity" htmlFor={`req-qty-${r.key}`} error={errors[`lines.${i}.qty`]}>
                  <Input id={`req-qty-${r.key}`} inputMode="decimal" value={r.qty} onChange={(e) => patchRow(r.key, { qty: e.target.value })} className="font-mono" />
                </Field>
                <Field label="Unit" htmlFor={`req-uom-${r.key}`}>
                  <Select value={r.uom} onValueChange={(v) => patchRow(r.key, { uom: v as Row["uom"] })}>
                    <SelectTrigger id={`req-uom-${r.key}`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {["m", "kg", "roll", "pcs"].map((u) => (
                        <SelectItem key={u} value={u}>
                          {u}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove item ${i + 1}`}
                  disabled={rows.length === 1}
                  onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                >
                  <X aria-hidden strokeWidth={1.75} />
                </Button>
              </div>
            ))}
            <Button variant="link" className="self-start" onClick={() => setRows((rs) => [...rs, blank(Math.max(...rs.map((r) => r.key)) + 1)])}>
              <Plus aria-hidden strokeWidth={1.75} />
              Add another item
            </Button>
          </fieldset>
          {(errors.form || errors.lines) && <FieldError>{errors.form ?? errors.lines}</FieldError>}
          <div className="flex gap-2">
            <Button loading={create.isPending} onClick={() => void save(true)}>
              Send to sourcing for approval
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

/** The form needs the requisition.raise action; anyone else sees the page read-only. */
export function RequisitionForm() {
  const { user } = useActor();
  if (!canDo(user, "requisition.raise")) return <ViewOnly backHref="/buying/requisitions" backLabel="Requisitions" />;
  return <RequisitionFormBody />;
}
