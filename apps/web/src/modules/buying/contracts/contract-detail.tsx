"use client";

import { contractStatus, dayCount, daysLeft, renewalDraft } from "@enzi/domain/procurement/contract";
import { Button, ConfirmDialog, DetailPanel, EmptyState, HistoryTimeline, formatDateTime, formatINR, toast } from "@enzi/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useActivity, useLogActivity } from "@/src/data/activity";
import { useSession } from "@/src/data/session";
import users from "@/src/data/seed/users.json";
import { PageHeader } from "@/src/shell/page-header";
import { supplierHooks } from "../suppliers/data";
import { contractHooks, today } from "./data";
import { formatDay } from "./format";
import { READ_ONLY } from "../read-only";
import { ContractStatusPill } from "./status-pill";
import { editHref, recordHref } from "@/src/shell/links";

export function ContractDetail({ id }: { id: string }) {
  const router = useRouter();
  const { user, can } = useSession();
  const manage = can("contract.manage");
  const { data: contract, isPending } = contractHooks.useOne(id);
  const { data: supplier } = supplierHooks.useOne(contract?.supplierId);
  const create = contractHooks.useCreate();
  const update = contractHooks.useUpdate();
  const remove = contractHooks.useRemove();
  const { data: history = [] } = useActivity("contract", id);
  const log = useLogActivity();
  const [renewing, setRenewing] = useState(false);
  const renewStarted = useRef(false); // set synchronously, so a second click in the same tick is ignored

  if (isPending) return <PageHeader eyebrow="Buying" title="Contract" />;
  if (!contract) {
    return (
      <EmptyState
        title="We could not find this contract."
        action={<Link href="/buying/contracts" className="text-sm font-medium text-primary-text underline">Back to contracts</Link>}
      />
    );
  }

  const status = contractStatus(contract, today());
  const left = daysLeft(contract, today());
  const owner = users.find((u) => u.id === contract.ownerId)?.name ?? "Nobody";
  const canRenew = status === "expiring" || status === "expired";

  const renew = async () => {
    if (!manage) return void toast(READ_ONLY);
    if (renewStarted.current || contract.renewedToId) return;
    renewStarted.current = true;
    setRenewing(true);
    try {
      const next = await create.mutateAsync(renewalDraft(contract));
      await update.mutateAsync({ id, patch: { renewedToId: next.id } });
      await log({ recordType: "contract", recordId: id, by: user.name, text: `Renewed until ${formatDay(next.endDate)}` });
      await log({ recordType: "contract", recordId: next.id, by: user.name, text: `Started as the renewal of ${contract.title}` });
      toast(`Renewed. The next period runs ${formatDay(next.startDate)} to ${formatDay(next.endDate)}.`);
      router.push(recordHref("contracts", next.id));
    } catch (e) {
      renewStarted.current = false;
      setRenewing(false);
      throw e;
    }
  };
  const destroy = async () => {
    if (!manage) return void toast(READ_ONLY);
    await remove.mutateAsync(id);
    await log({ recordType: "contract", recordId: id, by: user.name, text: `Deleted ${contract.title}` });
    toast("The contract is deleted.");
    router.push("/buying/contracts");
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={supplier?.name ?? "Contract"}
        title={contract.title}
        subtitle={
          status === "expiring"
            ? left === 0 ? "Ends today." : `Ends in ${dayCount(left)}, on ${formatDay(contract.endDate)}.`
            : status === "expired"
              ? `Ended on ${formatDay(contract.endDate)} and was not renewed.`
              : status === "renewed"
                ? "This period has been renewed."
                : `Runs until ${formatDay(contract.endDate)}.`
        }
        back={{ label: "Buying · Contracts", href: "/buying/contracts" }}
        actions={
          <>
            <ContractStatusPill status={status} />
            {!manage ? null : canRenew ? (
              <>
                <Button onClick={renew} loading={renewing}>Renew for the next period</Button>
                <Button variant="outline" asChild>
                  <Link href={editHref("contracts", id)}>Edit contract</Link>
                </Button>
              </>
            ) : (
              <Button asChild>
                <Link href={editHref("contracts", id)}>Edit contract</Link>
              </Button>
            )}
            {manage && (
              <ConfirmDialog
                trigger={<Button variant="destructive">Delete contract</Button>}
                title="Delete this contract?"
                description="It disappears from the supplier and from the expiry reminders. It cannot be undone."
                confirmLabel="Delete contract"
                destructive
                onConfirm={destroy}
              />
            )}
          </>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <section aria-labelledby="terms-title">
          <h2 id="terms-title" className="mb-2 font-display text-base font-semibold">
            Terms
          </h2>
          <p className="text-sm">{contract.terms || "No terms were written down."}</p>
          {contract.renewedToId && (
            <p className="mt-4 text-sm">
              <Link href={recordHref("contracts", contract.renewedToId)} className="text-primary-text underline">
                See the next period
              </Link>
            </p>
          )}
          {contract.renewedFromId && (
            <p className="mt-4 text-sm">
              <Link href={recordHref("contracts", contract.renewedFromId)} className="text-primary-text underline">
                See the previous period
              </Link>
            </p>
          )}
        </section>
        <div className="flex flex-col gap-6">
          <DetailPanel
            title="Details"
            items={[
              {
                label: "Supplier",
                value: supplier ? (
                  <Link href={recordHref("suppliers", supplier.id)} className="text-primary-text underline">
                    {supplier.name}
                  </Link>
                ) : (
                  "Unknown"
                ),
              },
              { label: "Starts", value: formatDay(contract.startDate) },
              { label: "Ends", value: formatDay(contract.endDate) },
              { label: "Value", value: contract.valueInr === undefined ? "Not set" : formatINR(contract.valueInr) },
              { label: "Owner", value: owner },
            ]}
          />
          {history.length > 0 && (
            <HistoryTimeline entries={history.map((h) => ({ at: formatDateTime(h.at), text: `${h.text} · ${h.by}` }))} />
          )}
        </div>
      </div>
    </div>
  );
}
