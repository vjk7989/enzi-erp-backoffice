import { Button, toast } from "@enzi/ui";
import Link from "next/link";
import { useRef, type FormEvent, type ReactNode } from "react";
import { PageHeader } from "./page-header";
import { isStorageFull } from "./toast-failure";

type FormScreenProps = {
  eyebrow: string;
  title: string;
  subtitle?: string;
  back?: { label: string; href: string };
  onSubmit: () => void | Promise<void>;
  pending?: boolean;
  submitLabel: string;
  cancelHref: string;
  children: ReactNode;
};

/** Header, form, fields and the Save / Cancel footer every form shares. */
export function FormScreen({ eyebrow, title, subtitle, back, onSubmit, pending, submitLabel, cancelHref, children }: FormScreenProps) {
  const inFlight = useRef(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (pending || inFlight.current) return;
    inFlight.current = true;
    try {
      await onSubmit();
    } catch (err) {
      // A full storage already has its app-wide message (AppProviders).
      if (!isStorageFull(err)) toast.error("Could not save. Try again.");
    } finally {
      inFlight.current = false;
    }
  };
  return (
    <form onSubmit={submit} noValidate className="flex max-w-2xl flex-col gap-6">
      <PageHeader eyebrow={eyebrow} title={title} subtitle={subtitle} back={back} />
      {children}
      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>{submitLabel}</Button>
        <Button variant="outline" asChild>
          <Link href={cancelHref}>Cancel</Link>
        </Button>
      </div>
    </form>
  );
}
