import { Swatch } from "@enzi/ui";

const SIZES = { sm: { px: 32, swatch: "size-8" }, md: { px: 96, swatch: "size-24" } } as const;

/** An item picture, or its colour swatch as a square when there is none. The <img> is the documented exception to "all UI from @enzi/ui" (ADR-193). */
export function ItemImage({ src, swatch, alt, size }: { src?: string; swatch: string; alt: string; size: "sm" | "md" }) {
  const { px, swatch: box } = SIZES[size];
  if (!src) return <Swatch color={swatch} className={`${box} rounded-md`} />;
  const url = src.startsWith("/") ? `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}${src}` : src;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt={alt} width={px} height={px} className="shrink-0 rounded-md object-cover" style={{ width: px, height: px }} />;
}
