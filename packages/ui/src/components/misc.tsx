import * as React from "react";
import * as AvatarPrimitive from "@radix-ui/react-avatar";
import { Check, Sparkle } from "lucide-react";

import { cn } from "../lib/utils";
import { Button } from "./button";
import { Card, CardContent, CardHeader, CardTitle } from "./card";
import { StatusPill } from "./status-pill";

const SWATCHES = ["ember", "bone", "charcoal", "sage", "navy", "stone"];
const SWATCH_SIZES = { 16: "size-4 rounded-sm", 28: "size-7 rounded-md", tile: "aspect-[3/1.65] w-full rounded-md" };

/** A fabric colour. `color` is a swatch name ("ember") or any CSS colour from the style record. Decorative: put the name in text beside it. */
function Swatch({
  color,
  size,
  className,
}: {
  color: string;
  size?: keyof typeof SWATCH_SIZES;
  className?: string;
}) {
  const cls = SWATCH_SIZES[size && Object.hasOwn(SWATCH_SIZES, size) ? size : 16];
  const background = SWATCHES.includes(color) ? `var(--swatch-${color})` : color;
  return (
    <span
      data-slot="swatch"
      aria-hidden
      className={cn("inline-block shrink-0 ring-1 ring-foreground/[0.08] ring-inset", cls, className)}
      style={{ background }}
    />
  );
}

const AVATAR_SIZES = { 28: "size-7 text-[11px]", 52: "size-[52px] text-base" };
const AVATAR_TONES = { light: "bg-muted text-foreground", ink: "bg-ink-accent text-ink-foreground" };

function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}

function Avatar({
  name,
  size,
  tone,
  className,
}: {
  name: string;
  size?: keyof typeof AVATAR_SIZES;
  tone?: keyof typeof AVATAR_TONES;
  className?: string;
}) {
  const sz = AVATAR_SIZES[size && Object.hasOwn(AVATAR_SIZES, size) ? size : 28];
  const tn = AVATAR_TONES[tone && Object.hasOwn(AVATAR_TONES, tone) ? tone : "light"];
  return (
    <AvatarPrimitive.Root
      data-slot="avatar"
      role="img"
      aria-label={name}
      className={cn("inline-flex shrink-0 items-center justify-center rounded-full font-bold", sz, tn, className)}
    >
      <AvatarPrimitive.Fallback>{initials(name)}</AvatarPrimitive.Fallback>
    </AvatarPrimitive.Root>
  );
}

/** Say what is true and what to do. No illustration. */
function EmptyState({
  title,
  description,
  action,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div data-slot="empty-state" className={cn("flex flex-col items-start gap-2 p-6", className)}>
      <p className="font-display text-base font-semibold">{title}</p>
      {description ? <p className="text-xs text-muted-foreground">{description}</p> : null}
      {action}
    </div>
  );
}

function ErrorState({
  message,
  onRetry,
  className,
}: {
  message: React.ReactNode;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <div data-slot="error-state" role="alert" className={cn("flex flex-col items-start gap-2 p-6", className)}>
      <StatusPill tone="red">Could not load</StatusPill>
      <p className="text-sm">{message}</p>
      {onRetry ? (
        <Button variant="outline" size="sm" onClick={onRetry}>
          Try again
        </Button>
      ) : null}
    </div>
  );
}

const HINT_TONES = { card: "bg-card", page: "bg-attention" };

/** One sentence of context with numbers, never an instruction. */
function PaviiHint({
  tone,
  className,
  children,
}: {
  tone?: keyof typeof HINT_TONES;
  className?: string;
  children: React.ReactNode;
}) {
  const bg = HINT_TONES[tone && Object.hasOwn(HINT_TONES, tone) ? tone : "card"];
  return (
    <div data-slot="pavii-hint" className={cn("flex items-start gap-2 rounded-md px-3 py-2 text-xs", bg, className)}>
      <Sparkle aria-hidden className="mt-0.5 size-3.5 shrink-0 text-primary-text" />
      <p>
        <strong className="font-bold">Pavii:</strong> {children}
      </p>
    </div>
  );
}

/** Key and value pairs in a card: label 96 px wide, value beside it. */
function DetailPanel({
  title,
  items,
  className,
}: {
  title?: React.ReactNode;
  items: { label: React.ReactNode; value: React.ReactNode }[];
  className?: string;
}) {
  return (
    <Card data-slot="detail-panel" className={className}>
      {title ? (
        <CardHeader>
          <CardTitle>
            <h2>{title}</h2>
          </CardTitle>
        </CardHeader>
      ) : null}
      <CardContent>
        <dl className="m-0 grid grid-cols-[6rem_1fr] gap-x-4 gap-y-2 text-[13.5px]">
          {items.map((it, i) => (
            <React.Fragment key={i}>
              <dt className="text-muted-foreground">{it.label}</dt>
              <dd className="m-0">{it.value}</dd>
            </React.Fragment>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}

/** Newest first. Mono date-time on the left, a sentence on the right. */
function HistoryTimeline({
  title = "History",
  entries,
  className,
}: {
  title?: React.ReactNode;
  entries: { at: React.ReactNode; text: React.ReactNode }[];
  className?: string;
}) {
  return (
    <section data-slot="history-timeline" className={className}>
      <h2 className="mb-2 font-display text-base font-semibold">{title}</h2>
      <ol className="m-0 list-none p-0">
        {entries.map((e, i) => (
          <li key={i} className="flex gap-4 border-b border-border py-2 text-sm last:border-b-0">
            <span data-numeric className="w-24 shrink-0 font-mono text-[11.5px] text-muted-foreground">
              {e.at}
            </span>
            <span>{e.text}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function DoneList({
  items,
  className,
}: {
  items: { text: React.ReactNode; time?: React.ReactNode }[];
  className?: string;
}) {
  return (
    <ul data-slot="done-list" className={cn("m-0 flex list-none flex-col gap-2 p-0", className)}>
      {items.map((it, i) => (
        <li key={i} className="flex items-start gap-2 text-sm">
          <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
          <span className="flex flex-col">
            {it.text}
            {it.time ? <span className="text-xs text-muted-foreground">{it.time}</span> : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

export { Swatch, Avatar, EmptyState, ErrorState, PaviiHint, DetailPanel, HistoryTimeline, DoneList };
