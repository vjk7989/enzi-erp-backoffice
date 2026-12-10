"use client";

import {
  Button,
  Card,
  CardContent,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
} from "@enzi/ui";
import { nextNumber } from "@enzi/domain";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { z } from "zod";

import { PageHeader } from "@/src/shell/page-header";

import { can as canDo } from "@/src/data/permissions";
import { useActor } from "../requisitions/ctx";
import { ViewOnly } from "../requisitions/shared";
import { historyEntry } from "@enzi/domain/procurement/requisition";
import { useMasters } from "../masters";
import { sampleHooks, sampleRepo } from "./data";
import { recordHref } from "@/src/shell/links";

const Ask = z.object({
  materialId: z.string().min(1, "Choose the material"),
  supplierId: z.string().min(1, "Choose the supplier"),
});

function SampleFormBody() {
  const { materialLabel, materials, supplierName, suppliers } = useMasters();
  const router = useRouter();
  const { user, ctx } = useActor();
  const create = sampleHooks.useCreate();
  const [materialId, setMaterialId] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});

  const save = async () => {
    const check = Ask.safeParse({ materialId, supplierId });
    if (!check.success) {
      setErrors(Object.fromEntries(check.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    const existing = (await sampleRepo.list({ pageSize: 10_000 })).items.map((x) => x.number);
    const c = ctx();
    const made = await create.mutateAsync({
      number: nextNumber("SMP", existing),
      ...check.data,
      round: 1,
      requestedAt: c.at,
      status: "requested",
      approvals: {},
      ...(note.trim() ? { note: note.trim() } : {}),
      history: [historyEntry(c, `${user.name} asked ${supplierName(supplierId)} for a sample.`)],
    });
    toast(`${made.number} is asked for from ${supplierName(supplierId)}.`);
    router.push(recordHref("samples", made.id));
  };

  return (
    <>
      <PageHeader
        eyebrow="Buying"
        title="Which sample do you want?"
        subtitle="Pick the material and the supplier. When the sample arrives, the designer and then the founder approve it."
        back={{ label: "Samples", href: "/buying/samples" }}
      />
      <Card className="mt-6 max-w-xl">
        <CardContent className="flex flex-col gap-5">
          <Field label="Material" htmlFor="smp-material" error={errors.materialId}>
            <Select value={materialId} onValueChange={setMaterialId}>
              <SelectTrigger id="smp-material">
                <SelectValue placeholder="Choose a material" />
              </SelectTrigger>
              <SelectContent>
                {materials.map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    {materialLabel(m.id)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Supplier" htmlFor="smp-supplier" error={errors.supplierId}>
            <Select value={supplierId} onValueChange={setSupplierId}>
              <SelectTrigger id="smp-supplier">
                <SelectValue placeholder="Choose a supplier" />
              </SelectTrigger>
              <SelectContent>
                {suppliers.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Anything the mill should know?" htmlFor="smp-note">
            <Input id="smp-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="2 m cut, hand-loom finish" />
          </Field>
          <div>
            <Button loading={create.isPending} onClick={() => void save()}>
              Ask the supplier for a sample
            </Button>
          </div>
        </CardContent>
      </Card>
    </>
  );
}

/** The form needs the sample.manage action; anyone else sees the page read-only. */
export function SampleForm() {
  const { user } = useActor();
  if (!canDo(user, "sample.manage")) return <ViewOnly backHref="/buying/samples" backLabel="Samples" />;
  return <SampleFormBody />;
}
