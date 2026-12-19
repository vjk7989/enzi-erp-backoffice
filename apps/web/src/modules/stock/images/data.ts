"use client";

import type { Style } from "@enzi/domain/product/style";
import { useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import { resizePicture } from "./resize";

export interface ItemImageRow {
  id: string;
  createdAt: string;
  updatedAt: string;
  styleId: string;
  colourCode: string;
  /** A path under public/ ("/images/…") or a data URL. */
  src: string;
}

const ItemImageSchema = z.object({
  id: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  styleId: z.string(),
  colourCode: z.string(),
  src: z.string().refine((s) => s.startsWith("/images/") || s.startsWith("data:image/")),
});

/** One picture per style colour. The seed rows point at drawings under public/, so they add nothing to local storage. */
export const imageRepo = createLocalRepository<ItemImageRow>({
  name: "item-images",
  schema: ItemImageSchema,
  seed: [
    { id: "img-sty-pace-tee-ember", styleId: "sty-pace-tee", colourCode: "ember", src: "/images/styles/pace-tee-ember.svg" },
    { id: "img-sty-shift-hoodie-bone", styleId: "sty-shift-hoodie", colourCode: "bone", src: "/images/styles/shift-hoodie-bone.svg" },
    { id: "img-sty-flex-jogger-sage", styleId: "sty-flex-jogger", colourCode: "sage", src: "/images/styles/flex-jogger-sage.svg" },
    { id: "img-sty-arch-cap-charcoal", styleId: "sty-arch-cap", colourCode: "charcoal", src: "/images/styles/arch-cap-charcoal.svg" },
  ],
  version: 1,
});

export const imagesHooks = createEntityHooks("item-images", imageRepo);

const TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_DATA_URL = 120 * 1024;

const WRONG_TYPE = "Choose a JPEG, PNG or WebP picture.";
const STORAGE_FULL = "The browser's storage is full, so the picture was not saved. Remove another picture first.";

/** The first reason this file cannot be a picture, or null. */
export function pictureProblem(file: { type: string; size: number }): string | null {
  if (!TYPES.includes(file.type)) return WRONG_TYPE;
  if (file.size > MAX_FILE_BYTES) return "Choose a picture under 10 MB.";
  return null;
}

const pictureId = (styleId: string, colourCode: string) => `img-${styleId}-${colourCode}`;

/** Adds or replaces a colour's picture. Returns a sentence when it was refused (nothing written), else null. */
export function useSavePicture() {
  const qc = useQueryClient();
  return async (styleId: string, colourCode: string, file: File): Promise<string | null> => {
    const problem = pictureProblem(file);
    if (problem) return problem;
    let src: string;
    try {
      src = await resizePicture(file);
    } catch {
      return WRONG_TYPE;
    }
    if (src.length > MAX_DATA_URL) return "This picture is still over 120 KB after resizing. Choose a simpler one.";
    const id = pictureId(styleId, colourCode);
    try {
      if (await imageRepo.get(id)) await imageRepo.update(id, { src });
      else await imageRepo.createWithId(id, { styleId, colourCode, src });
    } catch {
      return STORAGE_FULL;
    }
    await qc.invalidateQueries({ queryKey: ["item-images"] });
    return null;
  };
}

/** Removes a colour's picture. Returns a sentence when the browser refused the write, else null. */
export function useRemovePicture() {
  const qc = useQueryClient();
  return async (styleId: string, colourCode: string): Promise<string | null> => {
    try {
      await imageRepo.remove(pictureId(styleId, colourCode));
    } catch {
      return STORAGE_FULL;
    }
    await qc.invalidateQueries({ queryKey: ["item-images"] });
    return null;
  };
}

export const pictureFor = (images: readonly ItemImageRow[], styleId: string, colourCode: string) =>
  images.find((i) => i.styleId === styleId && i.colourCode === colourCode);

/** The style's picture in lists: the first colour (style order) that has one. */
export const stylePicture = (images: readonly ItemImageRow[], style: Pick<Style, "id" | "colours">) =>
  style.colours.map((c) => pictureFor(images, style.id, c.code)).find((i) => i !== undefined);
