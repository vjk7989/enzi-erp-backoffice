"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

// A client-side hop, so the page also works in a static export (GitHub Pages, ADR-029).
export default function Home() {
  const router = useRouter();
  const hopped = useRef(false);
  useEffect(() => {
    if (hopped.current) return;
    hopped.current = true;
    router.replace("/today");
  }, [router]);
  return (
    <p className="p-6 text-sm">
      <Link href="/today" className="font-medium text-primary-text underline">
        Open the console
      </Link>
    </p>
  );
}
