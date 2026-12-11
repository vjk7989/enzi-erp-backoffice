import { existsSync } from "node:fs";
import { join } from "node:path";

import { notFound } from "next/navigation";

import { findNav, nav } from "@/src/shell/nav";
import { PageHeader } from "@/src/shell/page-header";

// Every placeholder path is listed up front, so the page also works in a static export (GitHub Pages, ADR-029),
// which cannot render on demand. Paths that have a real route folder are left out: the real route serves them.
export const dynamicParams = false;

const hasOwnPage = (href: string) => existsSync(join(process.cwd(), "app", "(console)", ...href.slice(1).split("/"), "page.tsx"));

export function generateStaticParams() {
  const hrefs = nav
    .flatMap((item) => [item.href, ...(item.children ?? []).map((c) => c.href)])
    .filter((href) => !hasOwnPage(href));
  // A module's Overview child shares the module href, so list each path once.
  return [...new Set(hrefs)].map((href) => ({ slug: href.slice(1).split("/") }));
}

export default async function ComingNextPage({ params }: { params: Promise<{ slug: string[] }> }) {
  const { slug } = await params;
  const path = `/${slug.join("/")}`;
  const match = findNav(path);
  if (!match || path === "/settings") notFound();
  const { item, child } = match;

  // Only Buying has a built Overview; another module's Overview child (same href) gets the module placeholder.
  return child && !(child.href === item.href && item.label !== "Buying") ? (
    <PageHeader
      eyebrow={item.label}
      title={child.label}
      subtitle={`This ${item.label} screen is being built.`}
      back={child.href === item.href ? undefined : { label: `${item.label} · Overview`, href: item.href }}
    />
  ) : (
    <PageHeader
      eyebrow={item.label}
      title={`${item.label} comes next`}
      subtitle="Buying is being built first; this module follows after approval."
    />
  );
}
