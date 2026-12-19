"use client";

import { companyProblem, type Company } from "@enzi/domain";
import { gs1PrefixProblem, isInStorePrefix } from "@enzi/domain/product/gtin";
import { skusOf } from "@enzi/domain/product/style";
import { can } from "@enzi/domain/access";
import { Button, Card, Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, Field, Input, Textarea, toast } from "@enzi/ui";
import Link from "next/link";
import { useRef, useState } from "react";

import { useSession } from "@/src/data/session";
import { companyHooks } from "@/src/modules/buying/masters";
import { canManageStyles } from "@/src/modules/stock/styles/access";
import { ALL, stylesHooks, useAssignBarcodes } from "@/src/modules/stock/styles/data";
import { PageHeader } from "@/src/shell/page-header";

const IN_STORE_NOTE = "In-store only: numbers starting with 20-29 work in your own stores and website, not at other retailers or marketplaces.";

const taxLabel = (c: Company) => (c.country === "India" ? "PAN" : "UEN");

export function CompanyPage() {
  const { user } = useSession();
  const manage = can(user, "money.post");
  const { data } = companyHooks.useList({ pageSize: 100 });
  const [editing, setEditing] = useState<Company | null>(null);
  const companies = data?.items ?? [];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Settings"
        title="Company"
        subtitle="Your companies. Country and currency are fixed."
        back={{ label: "Settings", href: "/settings" }}
      />
      {!manage && <p className="text-sm text-muted-foreground">Only finance and the founder can change company details and GSTINs.</p>}
      {companies.map((c) => (
        <Card key={c.id} className="flex flex-col gap-3 p-4">
          <h2 className="font-display text-base font-semibold">{c.name}</h2>
          <dl className="m-0 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[10rem_1fr]">
            <dt className="text-muted-foreground">Legal name</dt>
            <dd className="m-0">{c.legalName || "Not set"}</dd>
            <dt className="text-muted-foreground">Registered address</dt>
            <dd className="m-0">{c.address || "Not set"}</dd>
            <dt className="text-muted-foreground">{taxLabel(c)}</dt>
            <dd className="m-0">{c.taxId || "Not set"}</dd>
            <dt className="text-muted-foreground">Country</dt>
            <dd className="m-0">{c.country}</dd>
            <dt className="text-muted-foreground">Currency</dt>
            <dd className="m-0">{c.currency}</dd>
            {c.country === "India" && (
              <>
                <dt className="text-muted-foreground">GS1 prefix</dt>
                <dd className="m-0">
                  {c.gs1Prefix || "Not set"}
                  {c.gs1Prefix && isInStorePrefix(c.gs1Prefix) && <span className="block text-muted-foreground">{IN_STORE_NOTE}</span>}
                </dd>
              </>
            )}
          </dl>
          {c.country === "India" && <BarcodeAssign prefix={c.gs1Prefix} />}
          <div className="flex items-center gap-4 text-sm">
            {manage && (
              <Button variant="outline" onClick={() => setEditing(c)}>
                Edit {c.name}
              </Button>
            )}
            {c.country === "India" ? (
              <Link href="/settings/gstins" className="text-primary underline">
                GSTINs
              </Link>
            ) : (
              <span className="text-muted-foreground">{c.name} holds a UEN, not a GSTIN.</span>
            )}
          </div>
        </Card>
      ))}
      {editing && <CompanyDialog company={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function BarcodeAssign({ prefix }: { prefix: string | undefined }) {
  const { user } = useSession();
  const { data } = stylesHooks.useList(ALL);
  const assign = useAssignBarcodes();
  const [refusal, setRefusal] = useState<string | null>(null);
  const need = (data?.items ?? []).filter((s) => s.status === "active").flatMap(skusOf).filter((k) => !k.gtin).length;
  if (!canManageStyles(user)) return null;
  if (need === 0) return <p className="text-sm">Every SKU of an active style has a barcode.</p>;
  const run = async () => {
    const r = await assign(prefix);
    if (r.ok) {
      setRefusal(null);
      toast(r.text);
    } else setRefusal(r.text);
  };
  return (
    <div className="flex flex-col items-start gap-2 text-sm">
      <Button variant="outline" onClick={() => void run()}>
        Give barcodes to {need.toLocaleString("en-IN")} {need === 1 ? "SKU" : "SKUs"}
      </Button>
      {refusal && <p role="alert" className="text-destructive">{refusal}</p>}
    </div>
  );
}

function CompanyDialog({ company, onClose }: { company: Company; onClose: () => void }) {
  const update = companyHooks.useUpdate();
  const [name, setName] = useState(company.name);
  const [legalName, setLegalName] = useState(company.legalName ?? "");
  const [address, setAddress] = useState(company.address ?? "");
  const [taxId, setTaxId] = useState(company.taxId ?? "");
  const [gs1, setGs1] = useState(company.gs1Prefix ?? "");
  const [errors, setErrors] = useState<{ name?: string; taxId?: string; gs1?: string }>({});
  const india = company.country === "India";
  const saving = useRef(false);

  const save = async () => {
    const input = { name: name.trim(), legalName: legalName.trim(), address: address.trim(), taxId: taxId.trim().toUpperCase() };
    const problem = companyProblem(input, company.country);
    if (problem) return setErrors(problem.startsWith("Enter the company") ? { name: problem } : { taxId: problem });
    const gs1Problem = india ? gs1PrefixProblem(gs1) : null;
    if (gs1Problem) return setErrors({ gs1: gs1Problem });
    if (saving.current) return;
    saving.current = true;
    try {
      await update.mutateAsync({ id: company.id, patch: india ? { ...input, gs1Prefix: gs1.trim() || undefined } : input });
    } catch (e) {
      saving.current = false;
      throw e;
    }
    toast(`${input.name} is saved.`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogTitle className="font-display text-base font-semibold">Edit {company.name}</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">
          Country {company.country}, currency {company.currency}. These cannot be changed.
        </DialogDescription>
        <Field label="Company name" htmlFor="co-name" error={errors.name}>
          <Input id="co-name" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Legal name" htmlFor="co-legal">
          <Input id="co-legal" value={legalName} onChange={(e) => setLegalName(e.target.value)} />
        </Field>
        <Field label="Registered address" htmlFor="co-address">
          <Textarea id="co-address" value={address} onChange={(e) => setAddress(e.target.value)} />
        </Field>
        <Field label={taxLabel(company)} htmlFor="co-taxid" error={errors.taxId}>
          <Input id="co-taxid" value={taxId} onChange={(e) => setTaxId(e.target.value)} />
        </Field>
        {india && (
          <Field label="GS1 prefix" htmlFor="co-gs1" hint="Barcodes already given keep their number." error={errors.gs1}>
            <Input id="co-gs1" value={gs1} onChange={(e) => setGs1(e.target.value)} />
          </Field>
        )}
        {india && isInStorePrefix(gs1) && <p className="text-sm text-muted-foreground">{IN_STORE_NOTE}</p>}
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
