import { expect, test } from "@playwright/test";

const today = new Date().toLocaleDateString("en-CA");
const demo = async (page: import("@playwright/test").Page) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore live demo" }).click();
  await expect(
    page.getByRole("heading", { name: "Financial overview" }),
  ).toBeVisible();
  await expect(page.getByText("Total balance")).toBeVisible();
};

test("opens an isolated demo, renders charts and navigates to forecasts, assistant and reports", async ({
  page,
}) => {
  const failures: string[] = [];
  page.on("pageerror", (error) => failures.push(error.message));
  await demo(page);
  await expect(page.getByText("Synthetic demo")).toBeVisible();
  await expect(
    page
      .getByRole("img", { name: "Income versus expenses chart" })
      .locator(".recharts-bar-rectangle")
      .first(),
  ).toBeVisible();
  await expect(
    page.locator(".donut-wrap .recharts-pie-sector").first(),
  ).toBeVisible();
  await expect(
    page
      .locator(".cash-panel .recharts-xAxis .recharts-cartesian-axis-tick")
      .first(),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Open navigation" }),
  ).toBeHidden();
  await page.getByLabel("Date range").selectOption("monthly");
  await expect(
    page.getByRole("heading", { name: "Spending breakdown" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Predictions", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Actual vs. predicted spending" }),
  ).toBeVisible();
  await expect(
    page.getByRole("img", {
      name: "Actual versus predicted spending during evaluation",
    }),
  ).toBeVisible();
  await page.getByRole("link", { name: "AI assistant", exact: true }).click();
  await page
    .getByRole("button", { name: "How much did I spend this month?" })
    .click();
  await expect(
    page.locator(".chat-row.answer").getByText(/You spent .* across/),
  ).toBeVisible();
  await page.getByRole("link", { name: "Reports", exact: true }).click();
  const report = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Download Monthly summary PDF" })
    .click();
  expect((await report).suggestedFilename()).toBe("finwise-monthly.pdf");
  expect(failures).toEqual([]);
});

test("registers a user, saves and edits a categorized expense, imports CSV and persists login", async ({
  page,
}) => {
  await page.goto("/transactions/new");
  await expect(
    page.getByRole("heading", { name: "Welcome back" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Create an account" }).click();
  await page.getByLabel("Full name").fill("Browser Ledger");
  await page
    .getByLabel("Email address")
    .fill("e2e-" + Date.now() + "@example.test");
  await page
    .getByLabel("Password", { exact: true })
    .fill("A secure browser test passphrase");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(
    page.getByRole("heading", { name: "Financial overview" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Add transaction" }).click();
  await page.getByLabel("Transaction title").fill("Swiggy food delivery");
  await page.getByLabel("Amount (INR)").fill("550");
  await expect(page.getByText(/Food and Dining.*confidence/)).toBeVisible();
  await page
    .getByLabel("Category", { exact: true })
    .selectOption("Food and Dining");
  await page.getByRole("button", { name: "Save transaction" }).click();
  await expect(
    page.getByRole("heading", { name: "Transactions", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Edit Swiggy food delivery" }).click();
  await page.getByLabel("Amount (INR)").fill("575.40");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("cell", { name: /575\.4/ })).toBeVisible();
  await page.getByRole("button", { name: "Import CSV" }).click();
  await page
    .getByLabel("CSV file")
    .setInputFiles({
      name: "test.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        "title,amount,kind,day,category\nStation tea,54.00,expense," +
          today +
          ",Food and Dining\nStation tea,54.00,expense," +
          today +
          ",Food and Dining",
      ),
    });
  await expect(page.getByText(/1 valid · 1 possible duplicates/)).toBeVisible();
  await page
    .getByRole("button", { name: "Import transactions", exact: true })
    .click();
  await expect(page.getByText("Station tea", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText("Station tea", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Delete Station tea" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Delete", exact: true })
    .click();
  await expect(page.getByText("Station tea", { exact: true })).toHaveCount(0);
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Delete account" }).click();
  await page
    .getByLabel("Current password")
    .fill("A secure browser test passphrase");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Delete", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Explore live demo" }),
  ).toBeVisible();
});

test("mobile navigation, budget editor, theme and no page overflow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await demo(page);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("link", { name: "Budget planner", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Budget planner" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Create budget", exact: true })
    .click();
  await page.getByLabel("Category", { exact: true }).selectOption("Education");
  await page.getByLabel("Monthly limit").fill("5000");
  await page.getByRole("button", { name: "Save budget" }).click();
  await expect(
    page.getByRole("heading", { name: "Education", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Switch to dark mode" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});
