"use client";

import { COUNT_TYPES, COUNT_TYPE_LABELS, canCountAt, planProblems, type CountType } from "@enzi/domain/stock/count";
import { localToday } from "@enzi/domain/dates";
import { Button, Field, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, toast } from "@enzi/ui";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useSession } from "@/src/data/session";
import { ReadOnlyNotice } from "@/src/modules/buying/read-only";
import { PageHeader } from "@/src/shell/page-header";
import { locationHooks, ALL as PLACES } from "../locations/data";
import { countHref, planCount, useCountAction } from "./data";

const back = { label: "Stock · Counts", href: "/stock/counts" };

export function CountForm() {
  const router = useRouter();
  const { user, users, can } = useSession();
  const places = (locationHooks.useList(PLACES).data?.items ?? []).filter(
    (l) => (l.kind === "warehouse" || l.kind === "store") && canCountAt(user, l.id),
  );
  const plan = useCountAction(planCount);
  const [type, setType] = useState<CountType>("section");
  const [locationId, setLocationId] = useState(user.role === "store" ? (user.locationId ?? "") : "");
  const [zones, setZones] = useState<string[]>([]);
  const [dueDate, setDueDate] = useState(localToday());
  const [counterId, setCounterId] = useState(user.role === "store" ? user.id : "");
  const [problems, setProblems] = useState<string[]>([]);

  if (!can("stock.count")) return <ReadOnlyNotice back={back} description="The warehouse, the stores and the founder plan and run counts." />;

  const counters = users.filter((u) => u.status === "active" && canCountAt(u, locationId));
  const place = places.find((l) => l.id === locationId);
  const binZones = (place?.zones ?? []).filter((z) => (place?.bins ?? []).some((b) => b.zone === z.code));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const draft = { type, locationId, zones: type === "full" ? [] : zones, bins: [], dueDate, counterId };
    const found = planProblems(draft);
    if (found.length > 0) return setProblems(found);
    const saved = await plan.mutateAsync({ ...draft, createdBy: user.id });
    toast.success(`${saved.number} planned.`);
    router.push(countHref(saved.id));
  };

  return (
    <form onSubmit={submit} noValidate className="flex max-w-3xl flex-col gap-6">
      <PageHeader eyebrow="Stock" title="Plan a count" subtitle="Expected quantities are read from the ledger when counting starts." back={back} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Type" htmlFor="cnt-type">
          <Select value={type} onValueChange={(v) => setType(v as CountType)}>
            <SelectTrigger id="cnt-type">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {COUNT_TYPES.map((t) => (
                <SelectItem key={t} value={t}>
                  {COUNT_TYPE_LABELS[t]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Place" htmlFor="cnt-place">
          <Select value={locationId} onValueChange={(v) => { setLocationId(v); setZones([]); setCounterId(""); }}>
            <SelectTrigger id="cnt-place">
              <SelectValue placeholder="Choose a place" />
            </SelectTrigger>
            <SelectContent>
              {places.map((l) => (
                <SelectItem key={l.id} value={l.id}>
                  {l.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Due date" htmlFor="cnt-due">
          <Input id="cnt-due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
        </Field>
        <Field label="Counter" htmlFor="cnt-counter">
          <Select value={counterId} onValueChange={setCounterId}>
            <SelectTrigger id="cnt-counter">
              <SelectValue placeholder="Choose who counts" />
            </SelectTrigger>
            <SelectContent>
              {counters.map((u) => (
                <SelectItem key={u.id} value={u.id}>
                  {u.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>
      {type === "section" && binZones.length > 0 && (
        <fieldset className="flex flex-col gap-2">
          <legend className="text-[13px] font-semibold">Zones to count</legend>
          <p className="text-xs text-muted-foreground">Leave all unticked to count the whole place.</p>
          {binZones.map((z) => (
            <label key={z.code} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={zones.includes(z.code)}
                onChange={(e) => setZones((zs) => (e.target.checked ? [...zs, z.code] : zs.filter((c) => c !== z.code)))}
              />
              {z.name}
            </label>
          ))}
        </fieldset>
      )}
      {problems.length > 0 && (
        <ul role="alert" className="list-disc pl-5 text-sm text-destructive">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      <div>
        <Button type="submit" loading={plan.isPending}>
          Plan count
        </Button>
      </div>
    </form>
  );
}
