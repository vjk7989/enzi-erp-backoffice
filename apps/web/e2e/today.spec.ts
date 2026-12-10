import { expect, reload, test, useConsoleAs } from "./flow";

// Plan T1.15 S1.15.1 (attention items with owner and deadline), S1.15.2 (Today: one open TaskCard, Up next).
// The app uses the real clock, so seeded items may be "Overdue since …" ahead of today's "Decide by 18:00 today"
// short deliveries; the test puts cards off until it reaches a "Decide by" one rather than assuming an order.
test("Today shows Aditi a task card with a 'Decide by' deadline; 'Later today' moves on and the sidebar badge follows", async ({ page }) => {
  const main = page.getByRole("main");
  const sidebar = page.getByRole("navigation", { name: "Main" });
  const todayLink = sidebar.getByRole("link", { name: /^Today/ });
  const card = main.getByLabel("Needs you now");
  const cardTitle = card.getByRole("heading", { level: 2 });
  const upNext = main.locator("section").filter({ has: page.getByRole("heading", { name: /^Up next/ }) });

  await page.goto("/today");
  await useConsoleAs(page, "Aditi Rao");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(/^Good (morning|afternoon|evening), Aditi$/);
  await expect(card).toBeVisible();

  // The badge counts what is still to go today, and the progress line agrees.
  await expect(todayLink).toHaveAccessibleName(/^Today \d+$/);
  const before = Number((await todayLink.textContent())!.replace(/\D/g, ""));
  expect(before).toBeGreaterThan(1);
  await expect(main.getByText(`0 done · 0 for later · ${before} to go`)).toBeVisible();

  let later = 0;
  const putOff = async () => {
    const title = (await cardTitle.textContent())!.trim();
    const nextUp = (await upNext.getByRole("link").first().textContent())!;
    await card.getByRole("button", { name: "Later today" }).click();
    later += 1;
    // The card moves on to what headed Up next, and the badge drops by one.
    await expect(cardTitle).not.toHaveText(title);
    expect(nextUp).toContain((await cardTitle.textContent())!.trim());
    await expect(todayLink).toHaveAccessibleName(`Today ${before - later}`);
    await expect(main.getByText(`0 done · ${later} for later · ${before - later} to go`)).toBeVisible();
    // The put-off card waits at the end of Up next.
    await expect(upNext.getByRole("link").last()).toContainText(title);
    await expect(upNext.getByRole("link").last()).toContainText("Later today");
  };

  const decideBy = card.getByText(/^Decide by \d{2}:\d{2} today$/);
  while (!(await decideBy.isVisible()) && later < before - 1) await putOff();
  await expect(decideBy).toBeVisible();

  // "Later today" on the "Decide by" card moves on as well.
  await putOff();

  await reload(page);
  await expect(todayLink).toHaveAccessibleName(`Today ${before - later}`);
  await expect(main.getByText(`0 done · ${later} for later · ${before - later} to go`)).toBeVisible();

  // The queue is per user: the founder starts with nothing put off.
  await useConsoleAs(page, "Sujith");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(/, Sujith$/);
  await expect(main.getByText(/^0 done · 0 for later · \d+ to go$/)).toBeVisible();
});
