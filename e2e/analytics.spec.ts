import { expect, test } from "@playwright/test";

test("explores analytics, savings goals, anomaly review and model evaluation", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore live demo" }).click();
  await expect(page.getByRole("heading", { name: "Financial overview" })).toBeVisible();
  await page.getByRole("link", { name: "Expense analytics", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Monthly spending trend" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Savings growth" })).toBeVisible();
  await page.locator(".heat-grid button").last().click();
  await expect(page.locator(".heat-foot").first()).toContainText("₹");

  await page.getByRole("link", { name: "Savings goals", exact: true }).click();
  const goal = page.locator(".goal-card").filter({ hasText: "Emergency Fund" });
  await expect(goal).toBeVisible();
  await goal.getByRole("button", { name: "Record contribution" }).click();
  await page.getByLabel("Contribution amount").fill("1200");
  await page.getByRole("dialog").getByRole("button", { name: "Record contribution" }).click();
  await expect(goal.getByText(/52,200/)).toBeVisible();

  await page.getByRole("link", { name: "ML performance", exact: true }).click();
  await expect(page.getByText(/Unseen-merchant benchmark.*45 synthetic/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Confusion matrix" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Forecast evaluation" })).toBeVisible();

  await page.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name: "Notifications" }).click();
  await page.getByRole("button", { name: "Unusual expenses" }).click();
  const flag = page.locator(".notice").filter({ has: page.getByRole("button", { name: "Mark as normal" }) }).first();
  await expect(flag).toBeVisible();
  const heading = (await flag.locator("strong").textContent())!;
  await flag.getByRole("button", { name: "Mark as normal" }).click();
  await expect(page.getByText(heading, { exact: true })).toHaveCount(0);
});
