import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

type PageHeaderProps = {
  eyebrow: string;
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  back?: { label: string; href: string };
};

export function PageHeader({ eyebrow, title, subtitle, actions, back }: PageHeaderProps) {
  return (
    <header>
      {back && (
        <Link
          href={back.href}
          className="mb-3 inline-flex items-center gap-1 text-[13px] font-medium text-primary-text underline"
        >
          <ChevronLeft className="size-3.5" strokeWidth={1.75} aria-hidden />
          {back.label}
        </Link>
      )}
      <div className="flex items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-primary-text">
            {eyebrow}
          </p>
          <h1 className="font-display text-4xl font-extrabold tracking-tight text-foreground">
            {title}
          </h1>
          {subtitle && <p className="mt-1 text-[15px] text-muted-foreground">{subtitle}</p>}
        </div>
        {actions && <div className="flex items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}
