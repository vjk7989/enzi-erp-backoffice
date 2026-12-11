import { render, screen } from "@testing-library/react";
import { beforeEach } from "vitest";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import HandheldHome from "./page";

const as = (id: string) => {
  localStorage.setItem(SESSION_KEY, id);
  render(<HandheldHome />, { wrapper: AppProviders });
  return screen.queryAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")]);
};

const RECEIVE = ["Receive transfer", "/m/receive"];
const PUTAWAY = ["Put away", "/m/putaway"];
const PICK = ["Pick", "/m/pick"];
const COUNT = ["Count", "/m/count"];

describe("/m home", () => {
  beforeEach(() => localStorage.clear());

  it("founder sees all four tasks in order", () => {
    expect(as("usr-sujith")).toEqual([RECEIVE, PUTAWAY, PICK, COUNT]);
  });

  it("warehouse sees all four tasks", () => {
    expect(as("usr-rajesh")).toEqual([RECEIVE, PUTAWAY, PICK, COUNT]);
  });

  it("a store manager has no bins: Receive and Count only", () => {
    expect(as("usr-priya")).toEqual([RECEIVE, COUNT]);
  });

  it("sourcing has no handheld action and sees nothing", () => {
    expect(as("usr-aditi")).toEqual([]);
  });
});
