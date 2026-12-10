"use client";

import { Button, Card, formatDateTime, toast } from "@enzi/ui";
import { keepsFile, type Attachment } from "@enzi/domain/procurement/attachment";
import { useId, useState } from "react";

const readAsDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });

const sizeText = (bytes: number) => (bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

/** Files on a record. `canEdit` lets the user add and remove; otherwise the list is read-only. */
export function Attachments({ items, canEdit, by, onChange }: { items: readonly Attachment[] | undefined; canEdit: boolean; by: string; onChange: (next: Attachment[]) => void | Promise<void> }) {
  const inputId = useId();
  const [note, setNote] = useState("");
  const list = items ?? [];

  const add = async (file: File | undefined) => {
    if (!file) return;
    const keep = keepsFile({ sizeBytes: file.size, type: file.type });
    setNote(keep ? "" : "Only the file details are kept in this demo");
    const entry: Attachment = {
      id: crypto.randomUUID(),
      name: file.name,
      sizeBytes: file.size,
      type: file.type,
      ...(keep ? { dataUrl: await readAsDataUrl(file) } : {}),
      addedBy: by,
      addedAt: new Date().toISOString(),
    };
    await save([...list, entry]);
  };

  const save = async (next: Attachment[]) => {
    try {
      await onChange(next);
    } catch {
      toast("That did not save. Try again.");
    }
  };

  return (
    <Card className="gap-2 px-5 py-4" aria-label="Attachments">
      <h3 className="text-[13px] text-muted-foreground">Attachments</h3>
      {list.length === 0 ? <p className="text-sm text-muted-foreground">No files attached.</p> : null}
      <ul className="m-0 flex list-none flex-col gap-1 p-0 text-[13.5px]">
        {list.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{a.name}</span>
            <span className="text-xs text-muted-foreground">
              {sizeText(a.sizeBytes)} · {a.type || "unknown type"} · {a.addedBy} · {formatDateTime(a.addedAt)}
            </span>
            {a.dataUrl ? (
              <a href={a.dataUrl} target="_blank" rel="noreferrer" download={a.name} className="text-primary-text underline">
                View
              </a>
            ) : null}
            {canEdit ? (
              <Button variant="ghost" size="sm" aria-label={`Remove ${a.name}`} onClick={() => void save(list.filter((x) => x.id !== a.id))}>
                Remove
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      {canEdit ? (
        <div className="flex flex-col gap-1">
          <label htmlFor={inputId} className="text-[13px] font-semibold">
            Add a file
          </label>
          <input
            id={inputId}
            type="file"
            className="text-sm"
            onChange={(e) => {
              const input = e.currentTarget;
              void add(input.files?.[0]).then(() => {
                input.value = "";
              });
            }}
          />
          {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
        </div>
      ) : null}
    </Card>
  );
}
