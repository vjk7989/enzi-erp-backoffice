"use client";

import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, ConfirmDialog, toast } from "@enzi/ui";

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
      <Card className="mt-6 max-w-xl">
        <CardHeader>
          <CardTitle>
            <h2>Demo data</h2>
          </CardTitle>
          <CardDescription>
            Put every requisition, quote, sample and order back to how it was when the demo started. You will be
            using the console as the first person in the list again.
          </CardDescription>
        </CardHeader>
        <CardContent>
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
        </CardContent>
      </Card>
    </>
  );
}
