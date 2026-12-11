"use client";

import { Card, CardContent, CardHeader, CardTitle, EmptyState, formatDateTime } from "@enzi/ui";
import { messageHooks } from "./data";

/** The outbox for one customer, or one record of theirs: what would be sent, never sent in the demo. */
export function MessagesPanel({ customerId, refId }: { customerId: string; refId?: string }) {
  const { data } = messageHooks.useList({ filters: { customerId, ...(refId ? { refId } : {}) }, pageSize: 10_000 });
  const rows = [...(data?.items ?? [])].sort((a, b) => b.at.localeCompare(a.at));
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Messages</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <EmptyState title="No messages yet." />
        ) : (
          <ul className="flex flex-col gap-3">
            {rows.map((m) => (
              <li key={m.id} className="text-sm">
                <p>{m.text}</p>
                <p className="text-muted-foreground">
                  {m.channel === "email" ? "Email" : "WhatsApp"} · {formatDateTime(m.at)} · {m.status}
                </p>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
