/** The GST accounts, by system code of the starter chart (ADR-103). Names come from the live chart. Read-only; posting is unchanged. */
export const GST_ACCOUNTS = [
  { key: "outputCgst", label: "CGST on sales", code: "2200" },
  { key: "outputSgst", label: "SGST on sales", code: "2210" },
  { key: "outputIgst", label: "IGST on sales", code: "2220" },
  { key: "input", label: "GST paid on buys", code: "1400" },
  { key: "importIgst", label: "IGST paid on imports", code: "1410" },
] as const;
