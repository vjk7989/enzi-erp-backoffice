"use client";

import Link from "next/link";

import { useMasters } from "@/src/modules/buying/masters";
import { useSession } from "@/src/data/session";

const TASKS = [
  { label: "Receive transfer", href: "/m/receive", actions: ["transfer.receive"] },
  { label: "Put away", href: "/m/putaway", actions: ["stock.move"] },
  { label: "Pick", href: "/m/pick", actions: ["transfer.dispatch", "order.fulfil"] },
  { label: "Count", href: "/m/count", actions: ["stock.count"] },
];

export default function HandheldHome() {
  const { can, user } = useSession();
  const { locations } = useMasters();
  // Put away needs bins: a user tied to a place needs bins there; others (founder, warehouse) work at the warehouse.
  const canPutAway = can("stock.move") && (user.locationId ? (locations.find((l) => l.id === user.locationId)?.bins?.length ?? 0) > 0 : true);
  return (
    <>
      {TASKS.filter((t) => (t.href === "/m/putaway" ? canPutAway : t.actions.some(can))).map((t) => (
        <Link
          key={t.href}
          href={t.href}
          className="flex min-h-16 items-center rounded-lg bg-card px-4 text-lg font-semibold shadow-card"
        >
          {t.label}
        </Link>
      ))}
    </>
  );
}
