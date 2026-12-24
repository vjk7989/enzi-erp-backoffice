"use client";

import { ValidationError } from "@enzi/domain";
import { Button, Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, Field, Input, toast } from "@enzi/ui";
import { useState, type FormEvent } from "react";
import { savedListHooks, savedListRepo, type SavedFilters } from "@/src/data/saved-lists";
import { useSession } from "@/src/data/session";

type SavedListsProps = {
  screen: string;
  /** The filter values on the screen now; what "Save this list" keeps. */
  filters: SavedFilters;
  onApply: (filters: SavedFilters) => void;
};

/** The signed-in user's saved filter lists for one screen: choose, save, delete. */
export function SavedLists({ screen, filters, onApply }: SavedListsProps) {
  const { user } = useSession();
  const mine = { filters: { userId: user.id, screen }, pageSize: 10_000 };
  const lists = savedListHooks.useList({ ...mine, sort: { field: "name", dir: "asc" } }).data?.items ?? [];
  const create = savedListHooks.useCreate();
  const remove = savedListHooks.useRemove();
  const [chosenId, setChosenId] = useState("");
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const chosen = lists.find((l) => l.id === chosenId);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const wanted = name.trim().toLowerCase();
    if ((await savedListRepo.list(mine)).items.some((l) => l.name.toLowerCase() === wanted)) return setError("You already have a list with this name.");
    try {
      const row = await create.mutateAsync({ userId: user.id, screen, name, filters });
      setChosenId(row.id);
      setOpen(false);
      toast(`${row.name} is saved.`);
    } catch (err) {
      if (!(err instanceof ValidationError)) throw err;
      setError(Object.values(err.fieldErrors).flat().join(" "));
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      {lists.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline">Saved lists</Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            {lists.map((l) => (
              <DropdownMenuItem
                key={l.id}
                onSelect={() => {
                  setChosenId(l.id);
                  onApply(l.filters);
                }}
              >
                {l.name}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          setName("");
          setError("");
        }}
      >
        <DialogTrigger asChild>
          <Button variant="outline">Save this list</Button>
        </DialogTrigger>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle className="font-display text-base font-semibold">Save this list</DialogTitle>
          <form noValidate onSubmit={(e) => void save(e)} className="flex flex-col gap-4">
            <Field label="List name" htmlFor="saved-list-name" error={error || undefined}>
              <Input id="saved-list-name" value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <div className="flex justify-end gap-2">
              <DialogClose asChild>
                <Button type="button" variant="outline">
                  Not now
                </Button>
              </DialogClose>
              <Button type="submit" loading={create.isPending}>
                Save
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
      {chosen && (
        <Button
          variant="ghost"
          onClick={() => {
            void remove.mutateAsync(chosen.id).then(() => toast(`${chosen.name} is deleted.`));
          }}
        >
          {`Delete ${chosen.name}`}
        </Button>
      )}
    </div>
  );
}
