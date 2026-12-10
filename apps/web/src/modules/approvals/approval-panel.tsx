"use client";

import { ROLES } from "@enzi/domain/access";
import { canDecide, currentLevel, type ApprovalAction, type ApprovalActor, type ApprovalDocument, type ApprovalState } from "@enzi/domain/procurement/approvals";
import { Button, Card, Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, Field, StatusPill, Textarea, formatDateTime, type StatusTone } from "@enzi/ui";
import { useState } from "react";

const roleLabel = (id: string) => ROLES.find((r) => r.id === id)?.label ?? id;
const TONE: Record<ApprovalState["levels"][number]["status"], StatusTone> = { pending: "amber", approved: "green", rejected: "red", returned: "amber" };
const WORD = { pending: "Waiting", approved: "Approved", rejected: "Rejected", returned: "Returned" } as const;

/** The levels of an approval, who acted and when, and the buttons this person may press. */
export function ApprovalPanel({
  state,
  document,
  user,
  onAct,
}: {
  state: ApprovalState;
  document: ApprovalDocument;
  user: ApprovalActor;
  onAct: (action: ApprovalAction) => void;
}) {
  const [asking, setAsking] = useState<"reject" | "return" | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const decide = canDecide(state, document, user);
  const waiting = state.outcome === "pending";
  const mayWithdraw = waiting && user.id === state.submittedBy;
  const level = currentLevel(state);

  const close = () => {
    setAsking(null);
    setText("");
    setError("");
  };
  const confirm = () => {
    if (!text.trim()) return setError(asking === "reject" ? "Say why you are rejecting it." : "Say what needs to change.");
    onAct(asking === "reject" ? { type: "reject", note: text } : { type: "return", comment: text });
    close();
  };

  return (
    <Card className="gap-3 px-5 py-4" aria-label="Approval">
      <h3 className="text-[13px] text-muted-foreground">Approval</h3>
      <ol className="m-0 flex list-none flex-col gap-2 p-0">
        {state.levels.map((l, i) => (
          <li key={i} className="flex flex-col gap-0.5">
            <span className="flex items-center gap-2 text-sm">
              <span className="font-semibold">
                Level {i + 1} · {roleLabel(l.role)}
              </span>
              <StatusPill tone={TONE[l.status]}>{WORD[l.status]}</StatusPill>
            </span>
            {l.by && l.at ? (
              <span className="text-xs text-muted-foreground">
                {l.by} · {formatDateTime(l.at)}
              </span>
            ) : null}
            {l.note ? <span className="text-[13px]">&ldquo;{l.note}&rdquo;</span> : null}
          </li>
        ))}
      </ol>
      {waiting && level >= 0 && !decide ? (
        <p className="text-xs text-muted-foreground">Waiting for {roleLabel(state.levels[level].role).toLowerCase()} to decide.</p>
      ) : null}
      {decide || mayWithdraw ? (
        <div className="flex flex-wrap gap-2">
          {decide ? (
            <>
              <Button onClick={() => onAct({ type: "approve" })}>Approve</Button>
              <Button variant="outline" onClick={() => setAsking("return")}>
                Return for changes
              </Button>
              <Button variant="destructive" onClick={() => setAsking("reject")}>
                Reject
              </Button>
            </>
          ) : null}
          {mayWithdraw ? (
            <Button variant="ghost" onClick={() => onAct({ type: "withdraw" })}>
              Withdraw
            </Button>
          ) : null}
        </div>
      ) : null}
      {asking ? (
        <Dialog open onOpenChange={(open) => !open && close()}>
          <DialogContent>
            <DialogTitle className="font-display text-base font-semibold">{asking === "reject" ? "Reject this approval" : "Return for changes"}</DialogTitle>
            <DialogDescription className="text-sm text-muted-foreground">
              {asking === "reject" ? "It goes back to draft with your reason shown." : "It goes back to draft with your comment shown."}
            </DialogDescription>
            <Field label={asking === "reject" ? "Reason" : "Comment"} htmlFor="approval-note" error={error}>
              <Textarea id="approval-note" value={text} onChange={(e) => setText(e.target.value)} />
            </Field>
            <div className="flex justify-end gap-2">
              <DialogClose asChild>
                <Button variant="outline">Cancel</Button>
              </DialogClose>
              <Button variant={asking === "reject" ? "destructive" : "primary"} onClick={confirm}>
                {asking === "reject" ? "Reject it" : "Return it"}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
    </Card>
  );
}
