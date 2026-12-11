"use client";

import { CHANNELS, DEMO_OTP, normalisePhone, type Channel, type Customer } from "@enzi/domain/sales/customer";
import { Button, Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, Field, Input, toast } from "@enzi/ui";
import { useState } from "react";
import { customerHooks, ALL, useEnrol } from "./data";

const CHANNEL_LABEL: Record<Channel, string> = { whatsapp: "WhatsApp", email: "Email" };

/** Phone, demo code, consent and channel; saves a member. Exported so the till can reuse it. */
export function EnrolDialog({
  open,
  onOpenChange,
  via = "online",
  onEnrolled,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  via?: "online" | "store";
  onEnrolled?: (customer: Customer) => void;
}) {
  const enrol = useEnrol();
  const { data } = customerHooks.useList(ALL);
  const [phone, setPhone] = useState("");
  const [sent, setSent] = useState(false);
  const [otp, setOtp] = useState("");
  const [whatsapp, setWhatsapp] = useState(false);
  const [email, setEmail] = useState(false);
  const [chosen, setChannel] = useState<Channel>("whatsapp");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // The preferred channel must be one the customer agreed to; with no consent at all it stays WhatsApp.
  const allowed = CHANNELS.filter((c) => ({ whatsapp, email })[c]);
  const channel: Channel = allowed.length === 0 ? "whatsapp" : allowed.includes(chosen) ? chosen : allowed[0];
  const canPick = (c: Channel) => (allowed.length === 0 ? c === "whatsapp" : allowed.includes(c));

  const sendCode = () => {
    const p = normalisePhone(phone);
    if (!p) return setError("Enter a 10-digit Indian mobile number");
    if (data?.items.some((c) => c.phone === p && c.member)) return setError("Already a member");
    setError("");
    setSent(true);
  };

  const submit = async () => {
    setBusy(true);
    try {
      const res = await enrol(phone, otp, { via, consent: { whatsapp, email }, preferredChannel: channel });
      if (!res.ok) return setError(res.error);
      toast(`${res.customer.name ?? res.customer.phone} is now a member.`);
      onEnrolled?.(res.customer);
      onOpenChange(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle className="font-display text-base font-semibold">Enrol a member</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">Ask for the mobile number, then the code the customer receives.</DialogDescription>
        <Field label="Mobile number" htmlFor="enrol-phone">
          <Input id="enrol-phone" inputMode="tel" value={phone} disabled={sent} onChange={(e) => setPhone(e.target.value)} />
        </Field>
        {!sent ? (
          <Button onClick={sendCode}>Send code</Button>
        ) : (
          <>
            <p role="status" className="text-sm">
              Code sent (demo): {DEMO_OTP}
            </p>
            <Field label="Code" htmlFor="enrol-otp">
              <Input id="enrol-otp" inputMode="numeric" value={otp} onChange={(e) => setOtp(e.target.value)} />
            </Field>
            <fieldset className="flex flex-col gap-2 border-0 p-0">
              <legend className="text-sm font-medium">Messages the customer agrees to</legend>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={whatsapp} onChange={(e) => setWhatsapp(e.target.checked)} />
                WhatsApp messages
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={email} onChange={(e) => setEmail(e.target.checked)} />
                Email messages
              </label>
            </fieldset>
            <fieldset className="flex gap-4 border-0 p-0">
              <legend className="text-sm font-medium">Preferred channel</legend>
              {CHANNELS.map((c) => (
                <label key={c} className="flex items-center gap-2 text-sm">
                  <input type="radio" name="enrol-channel" checked={channel === c} disabled={!canPick(c)} onChange={() => setChannel(c)} />
                  {CHANNEL_LABEL[c]}
                </label>
              ))}
            </fieldset>
          </>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <DialogClose asChild>
            <Button variant="outline">Not now</Button>
          </DialogClose>
          {sent && (
            <Button loading={busy} onClick={submit}>
              Enrol
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
