"use client";

import { can } from "@enzi/domain/access";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, ConfirmDialog, toast } from "@enzi/ui";
import Link from "next/link";

import { useResetDemoData } from "@/src/data/providers";
import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";

export default function SettingsPage() {
  const reset = useResetDemoData();
  const { user } = useSession();

  return (
    <>
      <PageHeader
        eyebrow="Settings"
        title="Settings for this demo"
        subtitle={`You are using the console as ${user.name}. Everything you change is saved in this browser only.`}
      />
      <div className="mt-6 grid max-w-xl gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>
                <Link href="/settings/users" className="text-primary-text underline">
                  Users
                </Link>
              </h2>
            </CardTitle>
            <CardDescription>Who can sign in, and their role.</CardDescription>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>
                <Link href="/settings/roles" className="text-primary-text underline">
                  Roles and permissions
                </Link>
              </h2>
            </CardTitle>
            <CardDescription>What each role can do.</CardDescription>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>
                <Link href="/settings/approvals" className="text-primary-text underline">
                  Approval rules
                </Link>
              </h2>
            </CardTitle>
            <CardDescription>Which orders need approval, and who decides.</CardDescription>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>
                <Link href="/settings/company" className="text-primary-text underline">
                  Company
                </Link>
              </h2>
            </CardTitle>
            <CardDescription>Names, addresses and tax IDs of your companies.</CardDescription>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>
                <Link href="/settings/gstins" className="text-primary-text underline">
                  GSTINs
                </Link>
              </h2>
            </CardTitle>
            <CardDescription>GST registrations per state, and the GST accounts they post to.</CardDescription>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>
                <Link href="/settings/policies" className="text-primary-text underline">
                  Policies
                </Link>
              </h2>
            </CardTitle>
            <CardDescription>The business limits, such as the return window.</CardDescription>
          </CardHeader>
        </Card>
        {can(user, "audit.view") && (
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>
                  <Link href="/settings/audit" className="text-primary-text underline">
                    Audit trail
                  </Link>
                </h2>
              </CardTitle>
              <CardDescription>Who changed what, and when.</CardDescription>
            </CardHeader>
          </Card>
        )}
      </div>
      <Card className="mt-6 max-w-xl">
        <CardHeader>
          <CardTitle>
            <h2>Demo data</h2>
          </CardTitle>
          <CardDescription>
            Put every requisition, quote, sample and order back to how it was when the demo started. You will be
            signed out and taken to the sign-in page.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {!can(user, "demo.reset") ? (
            <p className="text-sm text-muted-foreground">Your role cannot reset the demo data.</p>
          ) : (
          <ConfirmDialog
            trigger={<Button variant="outline">Reset demo data</Button>}
            title="Reset the demo data?"
            description="Your changes in this browser will be lost and the starting records come back. This cannot be undone."
            confirmLabel="Reset the demo data"
            destructive
            onConfirm={() => {
              reset();
              toast("The demo data is back to its starting point.");
            }}
          />
          )}
        </CardContent>
      </Card>
    </>
  );
}
