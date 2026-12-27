"use client";

import { localToday, writtenDay } from "@enzi/domain/dates";
import { STAFF_TYPES, inMyTeam, type Staff } from "@enzi/domain/staff/staff";
import { Badge, Button, DataTable, FilterChips, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@enzi/ui";
import { Download } from "lucide-react";
import Link from "next/link";
import { useState, type ComponentProps } from "react";
import { useSession } from "@/src/data/session";
import { downloadCsv, toCsv } from "@/src/modules/buying/reports/csv";
import { locationHooks } from "@/src/modules/stock/locations/data";
import { recordHref } from "@/src/shell/links";
import { ListScreen } from "@/src/shell/list-screen";
import { ALL, TYPE_LABEL, staffHooks } from "./data";

const CHIPS = [
  { value: "working", label: "Working" },
  { value: "left", label: "Left" },
  { value: "all", label: "All" },
];
const ANY = "all";

export function StaffList() {
  const { user, can } = useSession();
  const { data, isPending } = staffHooks.useList(ALL);
  const places = locationHooks.useList(ALL).data?.items ?? [];
  const [show, setShow] = useState("working");
  const [placeId, setPlaceId] = useState(ANY);
  const [type, setType] = useState(ANY);

  const placeName = (id: string) => places.find((l) => l.id === id)?.name ?? "";
  // A leaving date still to come leaves the person under Working until it has passed.
  const today = localToday();
  const hasLeft = (s: Staff) => !!s.leftOn && s.leftOn < today;
  const mine = (data?.items ?? []).filter((s) => inMyTeam(user, s));
  const rows = mine.filter((s) => (show === ANY || hasLeft(s) === (show === "left")) && (placeId === ANY || s.locationId === placeId) && (type === ANY || s.type === type));

  const columns: ComponentProps<typeof DataTable<Staff>>["columns"] = [
    { accessorKey: "number", header: "Number" },
    {
      accessorKey: "name",
      header: "Name",
      cell: ({ row }) => (
        <span className="flex items-center gap-2">
          <Link href={recordHref("staff", row.original.id)} className="font-semibold text-primary-text underline">
            {row.original.name}
          </Link>
          {row.original.leftOn && <Badge>{hasLeft(row.original) ? "Left" : `Leaves ${writtenDay(row.original.leftOn)}`}</Badge>}
        </span>
      ),
    },
    { id: "place", header: "Place", accessorFn: (s) => placeName(s.locationId) },
    { accessorKey: "job", header: "Job" },
    { id: "type", header: "Type", accessorFn: (s) => TYPE_LABEL[s.type] },
    { accessorKey: "joinedOn", header: "Joined", cell: ({ row }) => writtenDay(row.original.joinedOn) },
  ];

  const exportCsv = () =>
    downloadCsv(
      "staff.csv",
      toCsv(
        ["Number", "Name", "Place", "Job", "Type", "Joined", "Left"],
        rows.map((s) => [s.number, s.name, placeName(s.locationId), s.job, TYPE_LABEL[s.type], s.joinedOn, s.leftOn ?? ""]),
      ),
    );

  const select = (label: string, value: string, set: (v: string) => void, options: [string, string][]) => (
    <Select value={value} onValueChange={set}>
      <SelectTrigger aria-label={label} className="h-8 w-64">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map(([v, text]) => (
          <SelectItem key={v} value={v}>
            {text}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  return (
    <ListScreen
      eyebrow="Company"
      title="Staff"
      subtitle="Who works for us, where, and since when."
      actions={
        <span className="flex gap-2">
          <Button variant="outline" onClick={exportCsv} disabled={rows.length === 0}>
            <Download aria-hidden /> Export CSV
          </Button>
          {can("staff.manage") && (
            <Button asChild>
              <Link href="/staff/new">New person</Link>
            </Button>
          )}
        </span>
      }
      filters={
        <>
          <FilterChips aria-label="Show" options={CHIPS} value={show} onValueChange={setShow} />
          {select("Place", placeId, setPlaceId, [[ANY, "All places"], ...places.filter((l) => mine.some((s) => s.locationId === l.id)).map((l): [string, string] => [l.id, l.name])])}
          {select("Type", type, setType, [[ANY, "All types"], ...STAFF_TYPES.map((t): [string, string] => [t, TYPE_LABEL[t]])])}
        </>
      }
      rows={rows}
      total={mine.length}
      noun="people"
      columns={columns}
      searchable
      loading={isPending}
      emptyText="Nobody matches."
    />
  );
}
