"use client";

import { RecordRoute } from "@/src/shell/record-route";
import { SessionView } from "@/src/modules/selling/till/session-view";

export default function Page() {
  return <RecordRoute backHref="/selling/till-sessions" backLabel="Till sessions" render={(id) => <SessionView id={id} />} />;
}
