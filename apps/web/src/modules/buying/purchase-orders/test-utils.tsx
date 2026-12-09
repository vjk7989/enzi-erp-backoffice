import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { render } from "@testing-library/react";
import type { ReactElement } from "react";

/** Renders a screen inside the data providers as the given seed user (founder by default). */
export function renderAs(ui: ReactElement, userId = "usr-sujith") {
  localStorage.setItem(SESSION_KEY, userId);
  return render(<AppProviders>{ui}</AppProviders>);
}

export const PO_212 = "po-in-000212";
