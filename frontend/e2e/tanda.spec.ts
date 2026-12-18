import { expect, test } from "@playwright/test";

test.describe("Tanda MX — Mobile E2E (390x844)", () => {
  test("renders mobile header on one row with zero horizontal overflow", async ({ page }) => {
    await page.goto("/");

    await expect(page.getByRole("heading", { name: "Tanda" })).toBeVisible();
    await expect(page.getByRole("button", { name: /País del catálogo/i })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sala en vivo" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Ejemplo" })).toBeVisible();

    // Wait for initial poster grid to load from /api/search
    await expect(page.getByRole("button", { name: /El Origen \(Inception\)/i })).toBeVisible();

    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(hasOverflow).toBe(false);
  });

  test("loads example, computes Top 5 on Premiere stage, and returns to edit", async ({ page }) => {
    await page.goto("/");

    await page.getByRole("button", { name: "Ejemplo" }).click();
    await expect(page.getByRole("tab", { name: /Ana/i })).toBeVisible();
    await expect(page.getByRole("tab", { name: /Diego/i })).toBeVisible();
    await expect(page.getByRole("tab", { name: /Sofía/i })).toBeVisible();

    await page.getByRole("button", { name: "Ver Top 5" }).click();

    await expect(page.getByRole("heading", { name: /Top 5 para el grupo/i })).toBeVisible({
      timeout: 45_000,
    });
    await expect(page.getByText("01", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /Copiar para WhatsApp/i })).toBeVisible();

    await page.getByRole("button", { name: /Editar/i }).click();
    await expect(page.getByRole("heading", { name: "Tanda" })).toBeVisible();
  });

  test("creates a live room with QR code and exits cleanly", async ({ page }) => {
    await page.goto("/");

    await page.getByRole("button", { name: "Sala en vivo" }).click();
    await page.getByLabel("Tu nombre para crear sala").fill("Ana");
    await page.getByRole("button", { name: "Crear sala" }).click();

    await expect(page.getByRole("region", { name: "Sala en vivo activa" })).toBeVisible();
    await expect(page.getByRole("img", { name: /Código QR para unirse a la sala/i })).toBeVisible();

    await page.getByRole("button", { name: "Salir" }).click();
    await expect(page.getByRole("region", { name: "Sala en vivo activa" })).toBeHidden();
  });
});
