"use client";

import * as React from "react";
import * as LabelPrimitive from "@radix-ui/react-label";
import * as SelectPrimitive from "@radix-ui/react-select";
import { Check, ChevronDown, CircleAlert } from "lucide-react";

import { cn } from "../lib/utils";
import { inputStyles } from "./input";

/** What a Field tells the control inside it, for controls (a Radix Select trigger) that cloneElement cannot reach. */
const FieldContext = React.createContext<{ htmlFor: string; invalid: boolean; describedBy: string } | null>(null);

function Label({ className, ...props }: React.ComponentProps<typeof LabelPrimitive.Root>) {
  return (
    <LabelPrimitive.Root
      data-slot="label"
      className={cn("text-[13px] leading-5 font-semibold text-foreground", className)}
      {...props}
    />
  );
}

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(inputStyles, "h-auto min-h-20 py-2", className)}
      {...props}
    />
  );
}

function FieldHint({ className, ...props }: React.ComponentProps<"p">) {
  return <p data-slot="field-hint" className={cn("text-xs text-muted-foreground", className)} {...props} />;
}

function FieldError({ className, children, ...props }: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="field-error"
      role="alert"
      className={cn("flex items-center gap-1 text-xs text-destructive", className)}
      {...props}
    >
      <CircleAlert aria-hidden className="size-3.5 shrink-0" />
      {children}
    </p>
  );
}

/** Label above, control, hint and error below. Pass the control's id as `htmlFor`. */
function Field({
  label,
  htmlFor,
  hint,
  error,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"div">, "id"> & {
  label: React.ReactNode;
  htmlFor: string;
  hint?: React.ReactNode;
  error?: React.ReactNode;
}) {
  return (
    <div data-slot="field" className={cn("flex flex-col gap-1.5", className)} {...props}>
      <FieldContext.Provider
        value={{
          htmlFor,
          invalid: Boolean(error),
          describedBy: [hint ? `${htmlFor}-hint` : "", error ? `${htmlFor}-error` : ""].filter(Boolean).join(" "),
        }}
      >
      <Label htmlFor={htmlFor}>{label}</Label>
      {React.isValidElement<{ "aria-describedby"?: string }>(children)
        ? React.cloneElement(children, {
            ...(error ? { "aria-invalid": true } : {}),
            "aria-describedby":
              [
                ...new Set(
                  [children.props["aria-describedby"], hint ? `${htmlFor}-hint` : "", error ? `${htmlFor}-error` : ""]
                    .join(" ")
                    .split(/\s+/)
                    .filter(Boolean),
                ),
              ].join(" ") || undefined,
          } as React.Attributes)
        : children}
      {hint ? <FieldHint id={`${htmlFor}-hint`}>{hint}</FieldHint> : null}
      {error ? <FieldError id={`${htmlFor}-error`}>{error}</FieldError> : null}
      </FieldContext.Provider>
    </div>
  );
}

const Select = SelectPrimitive.Root;
const SelectValue = SelectPrimitive.Value;

function SelectTrigger({
  className,
  children,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Trigger>) {
  const field = React.useContext(FieldContext);
  const own = field && props.id === field.htmlFor ? field : null;
  return (
    <SelectPrimitive.Trigger
      data-slot="select-trigger"
      aria-invalid={own?.invalid ? true : undefined}
      aria-describedby={own?.describedBy || undefined}
      className={cn(inputStyles, "flex items-center justify-between gap-2 whitespace-nowrap data-[placeholder]:text-muted-foreground", className)}
      {...props}
    >
      {children}
      <SelectPrimitive.Icon asChild>
        <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      </SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
  );
}

function SelectContent({
  className,
  children,
  position = "popper",
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Content>) {
  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Content
        data-slot="select-content"
        position={position}
        className={cn(
          "relative z-50 max-h-72 min-w-32 overflow-hidden rounded-md bg-popover text-popover-foreground shadow-raised",
          position === "popper" && "w-[var(--radix-select-trigger-width)]",
          className,
        )}
        {...props}
      >
        <SelectPrimitive.Viewport className="p-1">{children}</SelectPrimitive.Viewport>
      </SelectPrimitive.Content>
    </SelectPrimitive.Portal>
  );
}

function SelectItem({
  className,
  children,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Item>) {
  return (
    <SelectPrimitive.Item
      data-slot="select-item"
      className={cn(
        "relative flex w-full cursor-default items-center rounded-sm py-1.5 pr-8 pl-2 text-sm outline-none select-none focus:bg-accent data-[disabled]:pointer-events-none data-[disabled]:opacity-50",
        className,
      )}
      {...props}
    >
      <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
      <SelectPrimitive.ItemIndicator className="absolute right-2">
        <Check aria-hidden className="size-4" />
      </SelectPrimitive.ItemIndicator>
    </SelectPrimitive.Item>
  );
}

export {
  Label,
  Textarea,
  Field,
  FieldHint,
  FieldError,
  Select,
  SelectValue,
  SelectTrigger,
  SelectContent,
  SelectItem,
};
