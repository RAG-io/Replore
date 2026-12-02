import { expect, test } from "@playwright/test";

test("landing page renders and the pricing page reads live limits", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });

  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();

  await page.getByRole("link", { name: "Pricing", exact: true }).first().click();
  await expect(page).toHaveURL(/\/pricing$/);
  await expect(page.getByRole("heading", { name: /free for everyone/i }).first()).toBeVisible();
  await expect(page.getByText(/Public Repositories/i).first()).toBeVisible();
  await expect(page.getByText(/\d+ per UTC day/).first()).toBeVisible();

  expect(consoleErrors).toEqual([]);
});
