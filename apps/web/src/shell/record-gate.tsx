"use client";

import { EmptyState } from "@enzi/ui";
import Link from "next/link";
import type { ReactNode } from "react";
import { ReadOnlyNotice } from "@/src/modules/buying/read-only";
import { PageHeader } from "./page-header";

type BaseProps<T> = {
  allowed?: boolean;
  isPending: boolean;
  record: T | null | undefined;
  noun: string;
  back: { label: string; href: string };
  /** `{ eyebrow, title }` renders a PageHeader; any other node is rendered as is; missing renders nothing. */
  loading?: { eyebrow: string; title: string } | ReactNode;
  readOnlyText?: string;
};

type GateProps<T> = BaseProps<T> & { id?: string };

/** The read-only, loading or not-found node for a record screen, or null when the record is ready. For screens that cannot nest their body in `RecordGate`. */
export function gateFor<T>({ allowed = true, id, isPending, record, noun, back, loading, readOnlyText }: GateProps<T>): ReactNode {
  if (!allowed) return <ReadOnlyNotice back={back} description={readOnlyText} />;
  if (id && isPending) {
    if (typeof loading === "object" && loading !== null && "eyebrow" in loading) return <PageHeader eyebrow={loading.eyebrow} title={loading.title} />;
    return <>{loading}</>;
  }
  if (id && record == null) {
    return <EmptyState title={`We could not find this ${noun}.`} action={<Link href={back.href} className="text-sm font-medium text-primary-text underline">{back.label}</Link>} />;
  }
  return null;
}

/** Permission, loading and not-found states of a record screen, in that order. */
export function RecordGate<T>(props: BaseProps<T> & { id: string; children: (record: T) => ReactNode }): ReactNode;
export function RecordGate<T>(props: BaseProps<T> & { id?: string; children: (record: T | undefined) => ReactNode }): ReactNode;
export function RecordGate<T>({ children, ...gateProps }: GateProps<T> & { children: (record: T | undefined) => ReactNode }) {
  return gateFor(gateProps) ?? <>{children(gateProps.record ?? undefined)}</>;
}
