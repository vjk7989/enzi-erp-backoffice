"use client";

import { ACTIONS, AREAS, ROLES, can } from "@enzi/domain/access";
import { Button } from "@enzi/ui";
import { Check } from "lucide-react";
import Link from "next/link";
import { Fragment } from "react";

import { useRolePermissions } from "@/src/data/role-permissions";
import { PageHeader } from "@/src/shell/page-header";

/** Read-only: what each role can do now, straight from the access model. */
export function RolesPage() {
  // No stored change on the server and while hydrating, so the first render is the defaults on both sides.
  const changed = useRolePermissions().length > 0;
  const grouped = AREAS.map((area) => ({ area, actions: ACTIONS.filter((a) => a.area === area.id) })).filter((g) => g.actions.length > 0);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Settings"
        title="Roles and permissions"
        subtitle="What each role can do in the console. This list is read-only; it is the same rule set every screen uses."
        back={{ label: "Settings", href: "/settings" }}
        actions={
          <Button asChild variant="outline">
            <Link href="/settings/roles/edit">Change what a role can do</Link>
          </Button>
        }
      />
      <section aria-labelledby="roles-title">
        <h2 id="roles-title" className="mb-2 font-display text-base font-semibold">
          Roles
        </h2>
        <dl className="m-0 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[10rem_1fr]">
          {ROLES.map((r) => (
            <Fragment key={r.id}>
              <dt className="font-semibold">{r.label}</dt>
              <dd className="m-0 text-muted-foreground">{r.description}</dd>
            </Fragment>
          ))}
        </dl>
      </section>
      <div className="overflow-x-auto rounded-lg bg-card shadow-card">
        <table className="w-full border-collapse text-[13.5px]">
          <caption className="sr-only">Which role can do which action</caption>
          <thead>
            <tr className="h-[var(--row-header-height)] bg-muted">
              <th scope="col" className="px-4 text-left text-xs font-medium text-muted-foreground">
                Action
              </th>
              {ROLES.map((r) => (
                <th key={r.id} scope="col" className="px-3 text-center text-xs font-medium text-muted-foreground">
                  {r.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {grouped.map(({ area, actions }) => (
              <Fragment key={area.id}>
                <tr className="bg-muted/50">
                  <th scope="rowgroup" colSpan={ROLES.length + 1} className="px-4 py-1.5 text-left text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                    {area.label}
                  </th>
                </tr>
                {actions.map((a) => (
                  <tr key={a.key} className="border-b border-border last:border-b-0">
                    <th scope="row" className="px-4 py-2 text-left font-normal">
                      <span className="block font-medium">{a.label}</span>
                      <span className="block text-xs text-muted-foreground">{a.description}</span>
                    </th>
                    {ROLES.map((r) => (
                      <td key={r.id} className="px-3 text-center">
                        {(changed ? can({ role: r.id }, a.key) : (a.roles as readonly string[]).includes(r.id)) ? (
                          <Check className="mx-auto size-4 text-success" strokeWidth={2} aria-label={`${r.label} can`} />
                        ) : (
                          <span className="sr-only">{r.label} cannot</span>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
