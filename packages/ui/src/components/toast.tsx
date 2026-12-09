import * as React from "react";
import { Toaster as Sonner, toast } from "sonner";

/** Ink fill, ivory text. Mount once near the root; call `toast("One sentence.")`. */
function Toaster(props: React.ComponentProps<typeof Sonner>) {
  return (
    <Sonner
      theme="light"
      style={
        {
          "--normal-bg": "var(--ink)",
          "--normal-text": "var(--ink-foreground)",
          "--normal-border": "var(--ink-accent)",
          fontFamily: "var(--font-sans)",
        } as React.CSSProperties
      }
      {...props}
    />
  );
}

export { Toaster, toast };
