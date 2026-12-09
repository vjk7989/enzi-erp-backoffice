import { formatDate } from "@enzi/ui";

/** `1 Jan 2026`: contracts span years, so the year stays. */
export const formatDay = (d: string) => `${formatDate(d)} ${d.slice(0, 4)}`;
