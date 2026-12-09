import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { Loader2 } from "lucide-react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "../lib/utils";

const variants = {
  variant: {
    primary: "bg-primary text-primary-foreground hover:bg-primary-hover",
    outline: "border border-border-strong bg-card text-foreground hover:bg-accent",
    ghost: "text-foreground hover:bg-accent",
    link: "text-primary-text underline underline-offset-4 hover:bg-accent",
    destructive: "text-destructive hover:bg-accent",
    dark: "bg-ink text-ink-foreground hover:bg-ink-accent",
  },
  size: {
    default: "h-9 px-3.5 has-[>svg]:px-3",
    sm: "h-8 gap-1.5 px-3 has-[>svg]:px-2.5",
    lg: "h-10 px-[18px] has-[>svg]:px-4",
    icon: "size-9",
  },
};

const buttonVariants = cva(
  "relative inline-flex shrink-0 items-center justify-center gap-2 rounded-sm font-display text-[13.5px] font-semibold whitespace-nowrap transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background motion-reduce:transition-none disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants,
    defaultVariants: {
      variant: "primary",
      size: "default",
    },
  },
);

function Button({
  className,
  variant,
  size,
  asChild = false,
  loading = false,
  children,
  disabled,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
    loading?: boolean;
  }) {
  const Comp = asChild ? Slot : "button";
  if (!variant || !Object.hasOwn(variants.variant, variant)) variant = undefined;
  if (!size || !Object.hasOwn(variants.size, size)) size = undefined;

  return (
    <Comp
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {asChild ? (
        children
      ) : loading ? (
        <>
          <Loader2
            aria-hidden
            className="absolute top-1/2 left-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 animate-spin motion-reduce:animate-none"
          />
          <span className="invisible contents">{children}</span>
        </>
      ) : (
        children
      )}
    </Comp>
  );
}

export { Button, buttonVariants };
