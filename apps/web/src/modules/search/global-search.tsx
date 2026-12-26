"use client";

import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";

import { useSession } from "@/src/data/session";
import { poHooks, ALL_ROWS } from "@/src/modules/buying/purchase-orders/data";
import { materialHooks } from "@/src/modules/buying/materials/data";
import { quoteHooks } from "@/src/modules/buying/quotes/data";
import { requisitionHooks } from "@/src/modules/buying/requisitions/data";
import { sampleHooks } from "@/src/modules/buying/samples/data";
import { ALL as ALL_SUPPLIERS, supplierHooks } from "@/src/modules/buying/suppliers/data";

import { ALL as ALL_STYLES, stylesHooks } from "@/src/modules/stock/styles/data";
import { useMasters } from "@/src/modules/buying/masters";
import { useMovements } from "@/src/modules/stock/ledger/data";
import { arrivalHooks } from "@/src/modules/warehouse/arrivals/data";
import { manifestHooks } from "@/src/modules/warehouse/manifests/data";
import { transferBatchHooks } from "@/src/modules/warehouse/transfer-batches/data";
import { ALL as ALL_TRANSFERS, transferHooks } from "@/src/modules/stock/transfers/data";
import { ALL as ALL_CUSTOMERS, customerHooks } from "@/src/modules/selling/customers/data";
import { customerReturnHooks } from "@/src/modules/selling/customer-returns/data";
import { ALL as ALL_ORDERS, orderHooks } from "@/src/modules/selling/orders/data";
import { ALL as ALL_SALES, saleHooks } from "@/src/modules/selling/till/data";
import { useCreditNotes, useTaxInvoices } from "@/src/modules/selling/tax-invoices/data";

import { actionHooks } from "@/src/modules/making/actions/data";
import { inspectionHooks } from "@/src/modules/making/inspections/data";
import { productionOrderHooks } from "@/src/modules/making/production-orders/data";
import { techPackHooks } from "@/src/modules/making/tech-packs/data";

import { journalHooks } from "@/src/modules/money/data";
import { landedCostHooks } from "@/src/modules/money/landed-costs/data";
import { runHooks } from "@/src/modules/money/payment-runs/data";
import { searchAll } from "./search";

const DEBOUNCE_MS = 200;

/** The top-bar search: results appear under the box as you type; Enter or a click opens one, Esc closes. */
export function GlobalSearch({ inputRef, initialText = "" }: { inputRef: React.RefObject<HTMLInputElement | null>; initialText?: string }) {
  const router = useRouter();
  const { user } = useSession();
  const listId = useId();
  const [text, setText] = useState(initialText); // typed in the top bar while this code was loading
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);

  const pos = poHooks.useList(ALL_ROWS);
  const suppliers = supplierHooks.useList(ALL_SUPPLIERS);
  const materials = materialHooks.useList(ALL_SUPPLIERS);
  const requisitions = requisitionHooks.useList(ALL_ROWS);
  const rfqs = quoteHooks.useList(ALL_ROWS);
  const samples = sampleHooks.useList(ALL_ROWS);
  const styles = stylesHooks.useList(ALL_STYLES);
  const transfers = transferHooks.useList(ALL_TRANSFERS);
  const salesOrders = orderHooks.useList(ALL_ORDERS);
  const customers = customerHooks.useList(ALL_CUSTOMERS);
  const returns = customerReturnHooks.useList(ALL_ORDERS);
  const sales = saleHooks.useList(ALL_SALES);
  const invoices = useTaxInvoices();
  const creditNotes = useCreditNotes();
  const arrivals = arrivalHooks.useList(ALL_ROWS);
  const batches = transferBatchHooks.useList(ALL_ROWS);
  const manifests = manifestHooks.useList(ALL_ROWS);
  const movements = useMovements();
  const techPacks = techPackHooks.useList(ALL_STYLES);
  const productionOrders = productionOrderHooks.useList(ALL_STYLES);
  const inspections = inspectionHooks.useList(ALL_STYLES);
  const actions = actionHooks.useList(ALL_STYLES);
  const journals = journalHooks.useList(ALL_STYLES);
  const paymentRuns = runHooks.useList(ALL_ROWS);
  const landedCosts = landedCostHooks.useList(ALL_ROWS);
  const m = useMasters();

  useEffect(() => {
    const t = setTimeout(() => setQuery(text), DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [text]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  const searchData = {
    pos: pos.data?.items ?? [],
    suppliers: suppliers.data?.items ?? [],
    materials: materials.data?.items ?? [],
    requisitions: requisitions.data?.items ?? [],
    rfqs: rfqs.data?.items ?? [],
    samples: samples.data?.items ?? [],
    styles: styles.data?.items ?? [],
    transfers: transfers.data?.items ?? [],
    salesOrders: salesOrders.data?.items ?? [],
    customers: customers.data?.items ?? [],
    returns: returns.data?.items ?? [],
    sales: sales.data?.items ?? [],
    invoices: invoices.data ?? [],
    creditNotes: creditNotes.data ?? [],
    arrivals: arrivals.data?.items ?? [],
    batches: batches.data?.items ?? [],
    manifests: manifests.data?.items ?? [],
    locations: m.locations,
    movements: movements.data ?? [],
    techPacks: techPacks.data?.items ?? [],
    productionOrders: productionOrders.data?.items ?? [],
    inspections: inspections.data?.items ?? [],
    actions: actions.data?.items ?? [],
    journals: journals.data?.items ?? [],
    paymentRuns: paymentRuns.data?.items ?? [],
    landedCosts: landedCosts.data?.items ?? [],
  };
  const results = searchAll(searchData, query, user ?? null);
  const showing = open && text.trim() !== "";
  const current = results[Math.min(active, results.length - 1)];

  const go = (href: string) => {
    setOpen(false);
    setText("");
    setQuery("");
    router.push(href);
  };

  return (
    <div ref={box} className="relative w-full max-w-[490px]">
      <label className="relative block">
        <span className="sr-only">Search</span>
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" strokeWidth={1.75} aria-hidden />
        <input
          ref={inputRef}
          type="search"
          autoComplete="off"
          placeholder="Find a style, an order, a person — or ask Pavii"
          value={text}
          aria-controls={showing ? listId : undefined}
          aria-activedescendant={showing && current ? `${listId}-${current.id}` : undefined}
          onChange={(e) => {
            setText(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setOpen(false);
            } else if (e.key === "ArrowDown" && results.length > 0) {
              e.preventDefault();
              setOpen(true);
              setActive((a) => Math.min(a + 1, results.length - 1));
            } else if (e.key === "ArrowUp" && results.length > 0) {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === "Enter" && open && text.trim() !== "") {
              e.preventDefault();
              // Before the pause is over, search the typed text now rather than waiting.
              const target = query === text ? current : searchAll(searchData, text, user ?? null)[0];
              if (target) {
                go(target.href);
              } else {
                setQuery(text);
                setOpen(true);
              }
            }
          }}
          className="h-9 w-full rounded-lg border border-border bg-card pl-9 pr-10 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
        />
        <kbd className="pointer-events-none absolute right-2 top-1/2 flex size-[18px] -translate-y-1/2 items-center justify-center rounded bg-muted font-mono text-[11px]">/</kbd>
      </label>
      {showing && (
        <div className="absolute top-11 z-30 max-h-[70vh] w-full overflow-y-auto rounded-lg bg-popover p-2 text-popover-foreground shadow-raised">
          {query !== text ? (
            <p className="px-2 py-3 text-sm text-muted-foreground">Looking…</p>
          ) : results.length === 0 ? (
            <p className="px-2 py-3 text-sm text-muted-foreground">Nothing matches “{text.trim()}”. Try a number, a supplier or a material.</p>
          ) : (
            <ul id={listId} role="listbox" aria-label="Search results" className="m-0 list-none p-0">
              {results.map((r, i) => (
                <li key={r.id} role="presentation">
                  {(i === 0 || results[i - 1].group !== r.group) && (
                    <p className="px-2 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{r.group}</p>
                  )}
                  <div
                    id={`${listId}-${r.id}`}
                    role="option"
                    aria-selected={r === current}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => go(r.href)}
                    className={`flex cursor-pointer flex-col rounded-sm px-2 py-1.5 hover:bg-accent ${r === current ? "bg-accent" : ""}`}
                  >
                    <span className="font-mono text-[13px] font-semibold">{r.label}</span>
                    <span className="text-xs text-muted-foreground">{r.sub}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
