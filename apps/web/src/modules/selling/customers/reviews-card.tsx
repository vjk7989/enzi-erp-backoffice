"use client";

import { localToday } from "@enzi/domain";
import { REVIEW_SOURCES, isNegative, markHandled, type Review, type ReviewSource } from "@enzi/domain/sales/review";
import { Button, Card, CardContent, CardHeader, CardTitle, Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, EmptyState, Field, SegmentedControl, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, StatusPill, Textarea, formatDate, toast } from "@enzi/ui";
import Link from "next/link";
import { useState } from "react";
import { useSession } from "@/src/data/session";
import { orderHooks } from "../orders/data";
import { ALL, reviewHooks } from "./data";

const SOURCE_LABEL: Record<ReviewSource, string> = { website: "Website", google: "Google", instagram: "Instagram" };
const NO_ORDER = "none";
const stars = (n: number) => "★".repeat(n) + "☆".repeat(5 - n);

/** One customer's reviews; staff with `customer.manage` can record one and close off a negative one. */
export function ReviewsCard({ customerId }: { customerId: string }) {
  const { user, can } = useSession();
  const manage = can("customer.manage");
  const { data } = reviewHooks.useList({ filters: { customerId }, ...ALL });
  const { data: orderData } = orderHooks.useList({ filters: { customerId }, ...ALL });
  const create = reviewHooks.useCreate();
  const update = reviewHooks.useUpdate();
  const rows = [...(data?.items ?? [])].sort((a, b) => b.at.localeCompare(a.at));
  const orders = orderData?.items ?? [];
  const numberOf = (id: string) => orders.find((o) => o.id === id)?.number ?? id;

  const [recording, setRecording] = useState(false);
  const [rating, setRating] = useState(0);
  const [source, setSource] = useState<ReviewSource>("website");
  const [text, setText] = useState("");
  const [orderId, setOrderId] = useState("");
  const [error, setError] = useState("");
  const [handling, setHandling] = useState<Review>();
  const [note, setNote] = useState("");
  const [noteError, setNoteError] = useState("");

  const record = async () => {
    const input = { customerId, rating, source, text: text.trim(), at: localToday(), ...(orderId ? { orderId } : {}) };
    if (!(rating >= 1) || !text.trim()) return setError(!(rating >= 1) ? "Pick 1 to 5 stars" : "Write what the customer said");
    await create.mutateAsync(input as never);
    toast("Review recorded.");
    setRecording(false);
    setRating(0);
    setText("");
    setOrderId("");
    setError("");
  };

  const handle = async () => {
    if (!handling) return;
    const res = markHandled(handling, note, user.name, localToday());
    if (!res.ok) return setNoteError(res.error);
    await update.mutateAsync({ id: handling.id, patch: { handled: res.review.handled } });
    toast("Review marked handled.");
    setHandling(undefined);
    setNote("");
    setNoteError("");
  };

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between">
        <CardTitle>
          <h2>Reviews</h2>
        </CardTitle>
        {manage && <Button onClick={() => setRecording(true)}>Record a review</Button>}
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <EmptyState title="No reviews yet." />
        ) : (
          <ul className="flex flex-col gap-4">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-col gap-1 text-sm">
                <p className="flex flex-wrap items-center gap-2">
                  <span role="img" aria-label={`${r.rating} out of 5 stars`}>
                    {stars(r.rating)}
                  </span>
                  <span>{SOURCE_LABEL[r.source]}</span>
                  <span className="text-muted-foreground">{formatDate(r.at)}</span>
                  {isNegative(r) && <StatusPill tone="red">Negative</StatusPill>}
                </p>
                <p>{r.text}</p>
                {r.orderId && (
                  <Link href={`/selling/orders/view?id=${encodeURIComponent(r.orderId)}`} className="w-fit text-primary-text underline">
                    {numberOf(r.orderId)}
                  </Link>
                )}
                {r.handled && (
                  <p className="text-muted-foreground">
                    Handled by {r.handled.by} on {formatDate(r.handled.at)}: {r.handled.note}
                  </p>
                )}
                {manage && isNegative(r) && !r.handled && (
                  <Button variant="outline" className="w-fit" onClick={() => setHandling(r)}>
                    Mark handled
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
      <Dialog open={recording} onOpenChange={setRecording}>
        <DialogContent>
          <DialogTitle className="font-display text-base font-semibold">Record a review</DialogTitle>
          <DialogDescription className="text-sm text-muted-foreground">Rating, where it was left, and what the customer said.</DialogDescription>
          <div className="flex flex-col gap-1">
            <span className="text-sm font-medium">Rating</span>
            <SegmentedControl
              aria-label="Rating"
              activationMode="manual"
              value={rating ? String(rating) : ""}
              onValueChange={(v) => setRating(Number(v))}
              options={[1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: String(n) }))}
            />
          </div>
          <Field label="Where" htmlFor="review-source">
            <Select value={source} onValueChange={(v) => setSource(v as ReviewSource)}>
              <SelectTrigger id="review-source">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {REVIEW_SOURCES.map((x) => (
                  <SelectItem key={x} value={x}>
                    {SOURCE_LABEL[x]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Review" htmlFor="review-text">
            <Textarea id="review-text" value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
          <Field label="Order (optional)" htmlFor="review-order">
            <Select value={orderId || NO_ORDER} onValueChange={(v) => setOrderId(v === NO_ORDER ? "" : v)}>
              <SelectTrigger id="review-order">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_ORDER}>No order</SelectItem>
                {orders.map((o) => (
                  <SelectItem key={o.id} value={o.id}>
                    {o.number}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button variant="outline">Not now</Button>
            </DialogClose>
            <Button loading={create.isPending} onClick={record}>
              Save review
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={!!handling} onOpenChange={(o) => !o && setHandling(undefined)}>
        <DialogContent>
          <DialogTitle className="font-display text-base font-semibold">Mark handled</DialogTitle>
          <DialogDescription className="text-sm text-muted-foreground">Say what was done for this customer.</DialogDescription>
          <Field label="Note" htmlFor="review-note">
            <Textarea id="review-note" value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          {noteError && (
            <p role="alert" className="text-sm text-destructive">
              {noteError}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button variant="outline">Not now</Button>
            </DialogClose>
            <Button loading={update.isPending} onClick={handle}>
              Save
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
