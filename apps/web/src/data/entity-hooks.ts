import type { EntityInput, ListQuery, Repository } from "@enzi/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

export function createEntityHooks<T extends { id: string }>(key: string, repo: Repository<T>) {
  const useInvalidate = () => {
    const qc = useQueryClient();
    return () => qc.invalidateQueries({ queryKey: [key] });
  };

  return {
    useList: (query: ListQuery = {}) =>
      useQuery({ queryKey: [key, "list", query], queryFn: () => repo.list(query) }),

    useOne: (id: string | undefined) =>
      useQuery({ queryKey: [key, "one", id], queryFn: async () => (await repo.get(id as string)) ?? null, enabled: !!id }),

    useCreate: () => {
      const invalidate = useInvalidate();
      return useMutation({ mutationFn: (input: EntityInput<T>) => repo.create(input), onSuccess: invalidate });
    },

    useUpdate: () => {
      const invalidate = useInvalidate();
      return useMutation({
        mutationFn: ({ id, patch }: { id: string; patch: Partial<EntityInput<T>> }) => repo.update(id, patch),
        onSuccess: invalidate,
      });
    },

    useRemove: () => {
      const invalidate = useInvalidate();
      return useMutation({ mutationFn: (id: string) => repo.remove(id), onSuccess: invalidate });
    },
  };
}
