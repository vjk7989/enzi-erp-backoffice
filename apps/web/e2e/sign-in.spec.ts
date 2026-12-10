import { ACCOUNTS, expect, reload, signInAs, signInWithPassword, signOut, test, userCard } from "./flow";

// ADR-030 / S1.20.2: demo sign-in, session guard, sign out; S1.20.3 accounts switched off by the founder.
const NO_MATCH = "That email and password do not match.";
const SWITCHED_OFF = "This account is switched off. Ask the founder to turn it back on.";

test("a signed-out visitor is sent to the sign-in page, wherever they start", async ({ page }) => {
  for (const path of ["/today", "/buying/purchase-orders/view?id=po-in-000212", "/settings/users"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/sign-in\/?$/);
    await expect(page.getByRole("heading", { level: 1, name: "Sign in to ENZI" })).toBeVisible();
  }
  await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);
});

test("the email and password form signs in, ignoring letter case in the email", async ({ page }) => {
  await signInWithPassword(page, "AdItI@Enzi.Example", ACCOUNTS["Aditi Rao"].password);
  await expect(page).toHaveURL(/\/today\/?$/);
  await expect(userCard(page)).toHaveAccessibleName(/^Signed in as Aditi Rao\./);
});

test("a wrong password, an unknown email and empty fields are refused with one message", async ({ page }) => {
  const main = page.getByRole("main");
  await signInWithPassword(page, ACCOUNTS["Aditi Rao"].email, "sourcing-dem0");
  await expect(main.getByText(NO_MATCH)).toBeVisible();
  await expect(page).toHaveURL(/\/sign-in\/?$/);
  // The password of another account does not open this one.
  await signInWithPassword(page, ACCOUNTS["Aditi Rao"].email, ACCOUNTS.Sujith.password);
  await expect(main.getByText(NO_MATCH)).toBeVisible();
  await signInWithPassword(page, "nobody@enzi.example", "founder-demo");
  await expect(main.getByText(NO_MATCH)).toBeVisible();
  await main.getByLabel("Work email").fill("");
  await main.getByLabel("Password", { exact: true }).fill("");
  await main.getByRole("button", { name: "Continue" }).click();
  await expect(main.getByText(NO_MATCH)).toBeVisible();
  await expect(page).toHaveURL(/\/sign-in\/?$/);
  // Nothing was saved as a session.
  await page.goto("/today");
  await expect(page).toHaveURL(/\/sign-in\/?$/);
});

test("an account the founder switches off cannot sign in, by password or demo button, until switched back on", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Sujith");
  await page.goto("/settings/users");
  const meera = main.getByRole("row").filter({ hasText: "Meera Iyer" });
  await meera.getByRole("button", { name: "Switch off" }).click();
  await expect(meera.getByText("Switched off")).toBeVisible();

  // The founder cannot switch himself off.
  await main.getByRole("row").filter({ hasText: "sujith@enzi.example" }).getByRole("button", { name: "Switch off" }).click();
  await expect(page.getByText("You cannot switch off your own account.")).toBeVisible();
  await reload(page);
  await expect(main.getByRole("row").filter({ hasText: "sujith@enzi.example" }).getByText("Active")).toBeVisible();
  await expect(meera.getByText("Switched off")).toBeVisible();

  await signOut(page);
  await expect(page).toHaveURL(/\/sign-in\/?$/);
  await signInWithPassword(page, ACCOUNTS["Meera Iyer"].email, ACCOUNTS["Meera Iyer"].password);
  await expect(main.getByText(SWITCHED_OFF)).toBeVisible();
  const demoButton = page.getByRole("region", { name: "Try a demo account" }).getByRole("button", { name: /^Sign in as Meera Iyer/ });
  await expect(demoButton).toContainText("switched off");
  await demoButton.click();
  await expect(main.getByText(SWITCHED_OFF)).toBeVisible();
  await expect(page).toHaveURL(/\/sign-in\/?$/);

  // Switched back on, she can sign in again.
  await signInAs(page, "Sujith");
  await page.goto("/settings/users");
  await meera.getByRole("button", { name: "Switch on" }).click();
  await expect(meera.getByText("Active")).toBeVisible();
  await signOut(page);
  await signInAs(page, "Meera Iyer");
});

test("sign out ends the session; a reload keeps a signed-in session", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Farah Khan");

  await page.goto("/buying/invoices/view?id=inv-000001");
  await expect(main.getByRole("heading", { level: 1 })).toContainText("ST-2291");
  await reload(page);
  await expect(userCard(page)).toHaveAccessibleName(/^Signed in as Farah Khan\./);
  await expect(main.getByRole("heading", { level: 1 })).toContainText("ST-2291");

  await signOut(page);
  await expect(page).toHaveURL(/\/sign-in\/?$/);
  await page.goto("/buying/invoices/view?id=inv-000001");
  await expect(page).toHaveURL(/\/sign-in\/?$/);
  await page.reload();
  await expect(page).toHaveURL(/\/sign-in\/?$/);
  await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);
});
