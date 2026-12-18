"use client";

import { gstinProblem, STATE_ABBRS, STATE_CODES, STATE_NAMES, type GstinRecord } from "@enzi/domain/sales/gst";
import { Button, Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, Field, Input, Textarea, toast } from "@enzi/ui";
import { useRef, useState } from "react";

import { issuedGstins } from "@/src/modules/selling/tax-invoices/data";

import { gstinHooks } from "./data";

type Errors = { gstin?: string; legalName?: string; address?: string };

/** Add a GSTIN (no `record`) or edit one. `others` are the stored GSTINs; `legalName` prefills a new one. */
export function GstinDialog({ record, others, companyName, legalName: defaultLegal, onClose }: { record?: GstinRecord; others: GstinRecord[]; companyName: string; legalName: string; onClose: () => void }) {
  const create = gstinHooks.useCreate();
  const update = gstinHooks.useUpdate();
  const [gstin, setGstin] = useState(record?.gstin ?? "");
  const [legalName, setLegalName] = useState(record?.legalName ?? defaultLegal);
  const [address, setAddress] = useState(record?.address ?? "");
  const [errors, setErrors] = useState<Errors>({});
  const saving = useRef(false);

  const code = gstin.trim().slice(0, 2);
  const typedState = STATE_ABBRS.find((a) => STATE_CODES[a] === code);

  const save = async () => {
    if (saving.current) return;
    saving.current = true;
    try {
      const number = gstin.trim().toUpperCase();
      const next = { gstin: number, legalName: legalName.trim(), address: address.trim() };
      const issued = !!record && (await issuedGstins()).has(record.gstin);
      const problem = gstinProblem(next, { records: others, before: record, issued, companyName });
      if (problem) {
        saving.current = false;
        return setErrors(problem.includes("legal name") ? { legalName: problem } : problem.includes("registered address") ? { address: problem } : { gstin: problem });
      }
      if (record) {
        const changed = record.gstin !== number;
        await update.mutateAsync({ id: record.id, patch: { ...next, ...(changed ? { demo: undefined } : {}) } });
        toast(`${number} is saved.`);
      } else {
        const state = STATE_ABBRS.find((a) => STATE_CODES[a] === number.slice(0, 2))!;
        await create.mutateAsync({ ...next, state, stateCode: STATE_CODES[state] } as never);
        toast(`${number} is added for ${STATE_NAMES[state]}.`);
      }
      onClose();
    } catch (e) {
      saving.current = false;
      throw e;
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogTitle className="font-display text-base font-semibold">{record ? `Edit ${record.gstin}` : "Add a GSTIN"}</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">One GSTIN for each state where {companyName} has a site.</DialogDescription>
        <Field label="GSTIN" htmlFor="g-gstin" error={errors.gstin} hint={typedState ? `State: ${STATE_NAMES[typedState]}` : undefined}>
          <Input id="g-gstin" value={gstin} onChange={(e) => setGstin(e.target.value)} />
        </Field>
        <Field label="Legal name" htmlFor="g-legal" error={errors.legalName}>
          <Input id="g-legal" value={legalName} onChange={(e) => setLegalName(e.target.value)} />
        </Field>
        <Field label="Registered address" htmlFor="g-address" error={errors.address}>
          <Textarea id="g-address" value={address} onChange={(e) => setAddress(e.target.value)} />
        </Field>
        <div className="flex justify-end gap-2">
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <Button onClick={() => void save()}>Save</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
