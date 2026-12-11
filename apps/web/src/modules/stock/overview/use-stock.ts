"use client";

import { useMemo } from "react";
import { useMasters } from "@/src/modules/buying/masters";
import { useBalances } from "../ledger/data";
import { ALL, stylesHooks } from "../styles/data";
import { skusOf } from "@enzi/domain/product/style";

/** Everything the stock views read: ledger balances, styles, places and companies. Quantities are never stored. */
export function useStockData() {
  const bal = useBalances();
  const sty = stylesHooks.useList(ALL);
  const { locations, companies, loading } = useMasters();
  const styles = useMemo(() => sty.data?.items ?? [], [sty.data]);
  const skus = useMemo(() => styles.flatMap(skusOf), [styles]);
  const rows = useMemo(() => bal.data ?? [], [bal.data]);
  return { loading: loading || bal.isPending || sty.isPending, rows, styles, skus, locations, companies };
}

export type StockData = ReturnType<typeof useStockData>;
