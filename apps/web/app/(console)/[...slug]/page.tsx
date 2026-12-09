import { notFound } from "next/navigation";

import { findNav, nav } from "@/src/shell/nav";
import { PageHeader } from "@/src/shell/page-header";

export const dynamicParams = false;

export function generateStaticParams() {
  return nav.flatMap((item) =>
    [item.href, ...(item.children?.map((c) => c.href) ?? [])].map((href) => ({
      slug: href.slice(1).split("/"),
    })),
  );
}

export default async function ComingNextPage({ params }: { params: Promise<{ slug: string[] }> }) {
  const { slug } = await params;
  const match = findNav(`/${slug.join("/")}`);
  if (!match) notFound();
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
