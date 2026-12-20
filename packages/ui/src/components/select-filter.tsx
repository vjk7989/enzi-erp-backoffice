import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./field";

type Option = string | { value: string; label: string };

/** Dropdown filter for a list; the first item (value "all") clears it. */
function SelectFilter({
  label,
  allLabel,
  options,
  value,
  onValueChange,
  className = "h-8 w-44",
}: {
  label: string;
  allLabel: string;
  options: Option[];
  value: string;
  onValueChange: (value: string) => void;
  className?: string;
}) {
  return (
    <Select value={value} onValueChange={onValueChange}>
      <SelectTrigger aria-label={label} className={className}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">{allLabel}</SelectItem>
        {options.map((o) => {
          const { value: v, label: l } = typeof o === "string" ? { value: o, label: o } : o;
          return (
            <SelectItem key={v} value={v}>
              {l}
            </SelectItem>
          );
        })}
      </SelectContent>
    </Select>
  );
}

export { SelectFilter };
