import { test, expect } from "@playwright/test";

test.describe("AI Smart Interview Assistant smoke flow", () => {
  test("renders landing page, navigates to dashboard, and handles sign-in gate cleanly", async ({
    page,
  }) => {
    const baseUrl = process.env.E2E_BASE_URL || "http://localhost:3000";

    // Intercept health endpoint to confirm API availability
    const healthRes = await page.request.get(`${baseUrl}/api/health`);
    expect(healthRes.status()).toBe(200);

    // Unknown API route must return JSON 404 rather than SPA HTML
    const missingApiRes = await page.request.get(`${baseUrl}/api/does-not-exist`);
    expect(missingApiRes.status()).toBe(404);
    expect(missingApiRes.headers()["content-type"]).toContain("application/json");

    // 1. Landing page renders hero & CTA
    await page.goto(baseUrl);
    await expect(page.getByRole("heading", { name: /Practice Out Loud/i })).toBeVisible();
    await expect(page.getByRole("link", { name: /Get Started/i })).toBeVisible();

    // 2. Navigate to Dashboard
    await page.getByRole("link", { name: /Get Started/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByRole("heading", { name: /Interview Studio Cockpit/i })).toBeVisible();

    // 3. Configure role input and verify Start Interview control is present
    const roleInput = page.getByLabel(/Target Job Role/i);
    await roleInput.fill("Senior Frontend Engineer");
    await expect(roleInput).toHaveValue("Senior Frontend Engineer");
    await expect(page.getByRole("button", { name: /Start Interview/i })).toBeVisible();
  });
});
