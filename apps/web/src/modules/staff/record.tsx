"use client";

import { writtenDay } from "@enzi/domain/dates";
import { STAFF_TYPES, inMyTeam, type Staff, type StaffType } from "@enzi/domain/staff/staff";
import { Button, Checkbox, DetailPanel, Field, HistoryTimeline, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, formatDateTime, toast } from "@enzi/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useSession } from "@/src/data/session";
import { companyHooks } from "@/src/modules/buying/masters";
import { locationHooks } from "@/src/modules/stock/locations/data";
import { FormScreen } from "@/src/shell/form-screen";
import { editHref, recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { RecordGate, gateFor } from "@/src/shell/record-gate";
import { toastFailure } from "@/src/shell/toast-failure";
import { ALL, TYPE_LABEL, staffHooks, useSaveStaff } from "./data";

const LIST = "/staff";
const BACK = { label: "Back to staff", href: LIST };
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const SIGN_IN_NOTE = "Also switch off the sign-in in Settings, if there is one.";

export function StaffRecord({ id }: { id: string }) {
  const { user, can } = useSession();
  const { data, isPending } = staffHooks.useOne(id);
  const places = locationHooks.useList(ALL).data?.items ?? [];
  const companies = companyHooks.useList(ALL).data?.items ?? [];
  // Someone outside the reader's team reads as not there, however the address was reached.
  const s = data && inMyTeam(user, data) ? data : null;

  const gate = gateFor({ id, isPending, record: s, noun: "person", back: BACK, loading: { eyebrow: "Staff", title: "Person" } });
  if (gate || !s) return gate;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Staff"
        title={s.name}
        back={{ label: "Staff", href: LIST }}
        actions={
          can("staff.manage") && (
            <Button asChild variant="outline">
              <Link href={editHref("staff", s.id)}>Edit</Link>
            </Button>
          )
        }
      />
      {s.leftOn && (
        <p role="note" className="rounded-md bg-highlight p-3 text-sm text-status-amber-foreground">
          {SIGN_IN_NOTE}
        </p>
      )}
      <DetailPanel
        title="Work"
        items={[
          { label: "Number", value: s.number },
          { label: "Company", value: companies.find((c) => c.id === s.companyId)?.name ?? "-" },
          { label: "Place", value: places.find((l) => l.id === s.locationId)?.name ?? "-" },
          { label: "Job", value: s.job },
          { label: "Type", value: TYPE_LABEL[s.type] },
          { label: "Joined", value: writtenDay(s.joinedOn) },
          { label: "Left", value: s.leftOn ? writtenDay(s.leftOn) : "-" },
          { label: "Weekly day off", value: s.weeklyOff.map((d) => DAYS[d]).join(", ") || "None" },
          { label: "Paid leave a year", value: `${s.paidLeaveDays} days` },
        ]}
      />
      {s.history.length > 0 && (
        <section className="flex flex-col gap-2" aria-label="History">
          <h2 className="font-display text-base font-semibold">History</h2>
          <HistoryTimeline entries={s.history.map((h) => ({ at: formatDateTime(h.at), text: `${h.text} · ${h.by}` }))} />
        </section>
      )}
    </div>
  );
}

export function StaffForm({ id }: { id?: string }) {
  const { data: existing, isPending } = staffHooks.useOne(id);
  const { user, can } = useSession();
  return (
    <RecordGate
      allowed={can("staff.manage")}
      id={id}
      isPending={isPending}
      record={existing && inMyTeam(user, existing) ? existing : null}
      noun="person"
      back={BACK}
      loading={{ eyebrow: "Staff", title: "Edit person" }}
      readOnlyText="HR and the founder keep the staff list."
    >
      {(record) => <FormBody existing={record} />}
    </RecordGate>
  );
}

function FormBody({ existing }: { existing?: Staff }) {
  const router = useRouter();
  const { user } = useSession();
  const save = useSaveStaff();
  const busy = useRef(false);
  const places = (locationHooks.useList(ALL).data?.items ?? []).filter((l) => l.kind !== "mill" && l.kind !== "factory");
  const companies = companyHooks.useList(ALL).data?.items ?? [];
  const [v, setV] = useState({
    name: existing?.name ?? "",
    companyId: existing?.companyId ?? "",
    locationId: existing?.locationId ?? "",
    job: existing?.job ?? "",
    type: existing?.type ?? ("full-time" as StaffType),
    joinedOn: existing?.joinedOn ?? "",
    leftOn: existing?.leftOn ?? "",
    paidLeaveDays: String(existing?.paidLeaveDays ?? ""),
  });
  const [weeklyOff, setWeeklyOff] = useState<number[]>(existing?.weeklyOff ?? [0]);
  const [error, setError] = useState("");

  const set = (key: keyof typeof v) => (value: string) => setV((cur) => ({ ...cur, [key]: value }));
  const field = (key: keyof typeof v) => ({ id: `st-${key}`, value: v[key], onChange: (e: { target: { value: string } }) => set(key)(e.target.value) });
  const select = (key: keyof typeof v, label: string, options: [string, string][]) => (
    <Field label={label} htmlFor={`st-${key}`}>
      <Select value={v[key]} onValueChange={set(key)}>
        <SelectTrigger id={`st-${key}`}>
          <SelectValue placeholder="Choose" />
        </SelectTrigger>
        <SelectContent>
          {options.map(([value, text]) => (
            <SelectItem key={value} value={value}>
              {text}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );

  const submit = async () => {
    if (busy.current) return;
    busy.current = true;
    setError("");
    try {
      const result = await save(
        existing?.id,
        {
          name: v.name.trim(),
          companyId: v.companyId,
          locationId: v.locationId,
          job: v.job.trim(),
          type: v.type,
          joinedOn: v.joinedOn,
          leftOn: v.leftOn || undefined,
          weeklyOff,
          // an emptied box is not zero
          paidLeaveDays: Number(v.paidLeaveDays.trim() || NaN),
        },
        user,
      );
      if (!result.ok) return setError(result.error);
      toast(`${result.row.name} is saved.`);
      router.push(recordHref("staff", result.row.id));
    } catch (e) {
      toastFailure(e);
    } finally {
      busy.current = false;
    }
  };

  const back = existing ? recordHref("staff", existing.id) : LIST;

  return (
    <FormScreen
      eyebrow="Staff"
      title={existing ? `Edit ${existing.name}` : "New person"}
      subtitle="Demo: use invented people and receipts only."
      back={{ label: existing ? existing.name : "Staff", href: back }}
      onSubmit={submit}
      submitLabel="Save person"
      cancelHref={back}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" htmlFor="st-name">
          <Input {...field("name")} />
        </Field>
        <Field label="Job" htmlFor="st-job">
          <Input {...field("job")} />
        </Field>
        {select("companyId", "Company", companies.map((c) => [c.id, c.name]))}
        {select("locationId", "Place of work", places.map((l) => [l.id, l.name]))}
        {select("type", "Type", STAFF_TYPES.map((t) => [t, TYPE_LABEL[t]]))}
        <Field label="Paid leave days a year" htmlFor="st-paidLeaveDays">
          <Input inputMode="numeric" {...field("paidLeaveDays")} />
        </Field>
        <Field label="Joined on" htmlFor="st-joinedOn">
          <Input type="date" {...field("joinedOn")} />
        </Field>
        <Field label="Left on" htmlFor="st-leftOn" hint={v.leftOn ? SIGN_IN_NOTE : "Leave empty while they work here."}>
          <Input type="date" {...field("leftOn")} />
        </Field>
      </div>
      <fieldset className="flex flex-wrap items-center gap-4">
        <legend className="mb-2 text-sm font-medium">Weekly day off</legend>
        {DAYS.map((name, d) => (
          <span key={name} className="flex items-center gap-2">
            <Checkbox id={`st-off-${d}`} checked={weeklyOff.includes(d)} onChange={(e) => setWeeklyOff((cur) => (e.target.checked ? [...cur, d].sort() : cur.filter((x) => x !== d)))} />
            <Label htmlFor={`st-off-${d}`}>{name}</Label>
          </span>
        ))}
      </fieldset>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </FormScreen>
  );
}
