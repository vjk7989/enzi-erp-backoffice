"use client";

import Link from "next/link";

import { Skeleton } from "@enzi/ui";
import { useMasters } from "@/src/modules/buying/masters";
import { useSession } from "@/src/data/session";
import { useActingUser } from "@/src/modules/approvals/data";
import { useMyTasks } from "@/src/modules/warehouse/tasks/data";

const TASKS = [
  { label: "Receive transfer", href: "/m/receive", actions: ["transfer.receive"] },
  { label: "Receive goods", href: "/m/receive-goods", actions: ["receipt.post"] },
  { label: "Put away", href: "/m/putaway", actions: ["stock.move"] },
  { label: "Pick", href: "/m/pick", actions: ["transfer.dispatch", "order.fulfil"] },
  { label: "Count", href: "/m/count", actions: ["stock.count"] },
];

/** The handheld screen that does this task, where there is one; otherwise the desktop page. */
const handheldHref = (t: { id: string; href: string }) =>
  t.id === "putaway" ? "/m/putaway" : t.id === "online-pick" || t.id.startsWith("batch-pick-") ? "/m/pick" : t.id === "receive" ? "/m/receive" : t.id === "counts" ? "/m/count" : t.href;

function MyTasks() {
  const { loading, tasks } = useMyTasks();
  return (
    <section aria-label="My tasks" className="flex flex-col gap-2">
      <h2 className="text-lg font-bold">My tasks</h2>
      {loading ? (
        <Skeleton className="h-16 w-full" aria-busy />
      ) : tasks.length === 0 ? (
        <p className="text-base text-muted-foreground">Nothing waits for you.</p>
      ) : (
        tasks.map((t) => (
          <Link key={t.id} href={handheldHref(t)} className="flex min-h-16 items-center justify-between gap-3 rounded-lg bg-card px-4 text-lg font-semibold shadow-card">
            <span>{t.title}</span>
            <span className="font-mono">
              {t.count} {t.unit}
            </span>
          </Link>
        ))
      )}
    </section>
  );
}

export default function HandheldHome() {
  const { can, user } = useSession();
  const { locations } = useMasters();
  const acting = useActingUser();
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
      <MyTasks />
      {(can("po.approve") || acting.actsFor.length > 0) && (
        <Link href="/m/approvals" className="flex min-h-16 items-center rounded-lg bg-card px-4 text-lg font-semibold shadow-card">
          Approvals
        </Link>
      )}
    </>
  );
}
