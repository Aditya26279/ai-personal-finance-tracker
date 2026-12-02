import { expect, test } from "@playwright/test";

test("a delayed startup profile response does not replace a new session", async ({ page }) => {
  let release!: () => void;
  const delayed = new Promise<void>((resolve) => { release = resolve; });
  let complete!: () => void;
  const profileSettled = new Promise<void>((resolve) => { complete = resolve; });
  await page.route("**/api/profile", async (route) => {
    await delayed;
    await route.fulfill({
      status: 401,
      json: { error: { message: "Sign in to continue." } },
    }).catch(() => {});
    complete();
  }, { times: 1 });

  try {
    await page.goto("/");
    await page.getByRole("button", { name: "Explore live demo" }).click();
    await expect(page.getByRole("heading", { name: "Financial overview" })).toBeVisible();
    release();
    await profileSettled;
    await page.getByRole("link", { name: "Transactions", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Transaction ledger" })).toBeVisible();
    await expect(page.getByText(/matching transactions/)).toBeVisible();
  } finally {
    release();
  }
});
