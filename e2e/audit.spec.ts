import { expect, test } from "@playwright/test";

test("320px layout, weekly evaluation and CSV template", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 });
  await page.goto("/");
  await page.getByRole("button", { name: "Explore live demo" }).click();
  await expect(page.getByRole("heading", { name: "Financial overview" })).toBeVisible();
  await expect(page.locator(".cash-panel .recharts-xAxis").first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  const drawer = page.getByRole("button", { name: "Open navigation" });
  await drawer.click();
  await page.keyboard.press("Escape");
  await expect(drawer).toBeFocused();
  await drawer.click();
  await page.getByRole("link", { name: "Predictions", exact: true }).click();
  await page.getByLabel("Forecast evaluation period").selectOption("weekly");
  await expect(page.getByText(/Two-period-ahead predictions/)).toBeVisible();
  const weekly = page.locator(".chart-canvas .recharts-xAxis .recharts-cartesian-axis-tick").first();
  await expect(weekly).toBeVisible();
  await expect(weekly).toHaveText(/\d+\s+[A-Za-z]+/);
  await drawer.click();
  await page.getByRole("link", { name: "Transactions", exact: true }).click();
  await page.getByRole("button", { name: "Import CSV" }).click();
  const template = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download a template" }).click();
  expect((await template).suggestedFilename()).toBe("finwise-template.csv");
});

test("category service failure is visible and manual entry remains available", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore live demo" }).click();
  await page.getByRole("link", { name: "Add transaction" }).click();
  await page.route("**/api/ml/categorize", route => route.fulfill({
    status: 503,
    json: { error: { message: "Category assistant temporarily unavailable" } },
  }));
  await page.getByLabel("Transaction title").fill("Manual QA expense");
  await expect(page.getByText(/Category suggestions are unavailable/)).toBeVisible();
  await page.getByLabel("Amount (INR)").fill("120.75");
  await page.getByLabel("Category", { exact: true }).selectOption("Other");
  await page.getByRole("button", { name: "Save transaction" }).click();
  await expect(page.getByText("Manual QA expense", { exact: true })).toBeVisible();
});

test("local password reset reports when email delivery is unavailable", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("link", { name: "Forgot password?" }).click();
  await expect(page.getByText("Password reset email is unavailable on this FinWise instance.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Send reset link" })).toBeDisabled();
});
