import { localToday } from "@enzi/domain/dates";
import { daysLeft, type Contract } from "@enzi/domain/procurement/contract";
import { lineRemaining, type PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import { formatQty } from "@enzi/ui";

import { addDays, seesEveryonesItems, type Person } from "./engine";
import { recordHref } from "@/src/shell/links";

export interface ComingUp {
  id: string;
  /** YYYY-MM-DD */
  date: string;
  text: string;
  href: string;
}

const LIVE = ["sent", "materials-issued", "confirmed", "in-production", "shipped", "partly-received"];

/** Order lines falling due and contracts ending in the next seven days, that are this person's (all of them for the founder). */
export function comingUp(
  d: {
    pos: PurchaseOrder[];
    contracts: Contract[];
    supplierName: (id: string) => string;
    materialName: (id: string) => string;
  },
  user: Pick<Person, "id" | "role">,
  today: string = localToday(),
): ComingUp[] {
  const last = addDays(today, 6);
  const mine = (ownerId: string) => seesEveryonesItems(user) || ownerId === user.id;
  const lines = d.pos
    .filter((po) => LIVE.includes(po.status) && mine(po.ownerId))
    .flatMap((po) =>
      po.lines
        .filter((l) => l.dueDate >= today && l.dueDate <= last && lineRemaining(l) > 0)
        .map((l) => ({
          id: `${po.id}-${l.id}`,
          date: l.dueDate,
          text: `${formatQty(lineRemaining(l), l.uom)} of ${d.materialName(l.materialId)} due from ${d.supplierName(po.supplierId)}`,
          href: recordHref("purchase-orders", po.id),
        })),
    );
  const ends = d.contracts
    .filter((c) => !c.renewedToId && mine(c.ownerId) && c.endDate >= today && c.endDate <= last && daysLeft(c, today) >= 0)
    .map((c) => ({ id: `contract-${c.id}`, date: c.endDate, text: `${d.supplierName(c.supplierId)} contract ends`, href: recordHref("contracts", c.id) }));
  return [...lines, ...ends].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}
