import { notFound } from "next/navigation";

import { findNav, nav } from "@/src/shell/nav";
import { PageHeader } from "@/src/shell/page-header";

// Real route folders win over this page at request time, so built Buying screens are served by
// their own pages; any Buying screen not built yet falls through to the placeholder below.
export const dynamicParams = true;

// Settings has its own route; Buying sub-pages are rendered on demand.
export function generateStaticParams() {
  return nav
    .map((item) => item.href)
    .filter((href) => href !== "/settings")
    .map((href) => ({ slug: href.slice(1).split("/") }));
}

export default async function ComingNextPage({ params }: { params: Promise<{ slug: string[] }> }) {
  const { slug } = await params;
  const path = `/${slug.join("/")}`;
  const match = findNav(path);
  if (!match || path === "/settings") notFound();
  const { item, child } = match;

  return child ? (
    <PageHeader
      eyebrow={item.label}
      title={child.label}
      subtitle="This Buying screen is being built."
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
