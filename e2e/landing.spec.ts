import { expect, test } from "@playwright/test";

test.describe("landing page", () => {
  test("shows the live bench with a triggered scope and a decoded bus", async ({ page }) => {
    await page.goto("./");

    // The bench mounted, the scope found its trigger and the analyzer decoded the I2C read
    await expect(page.locator("[data-slot=bench]")).toBeVisible();
    await expect(page.locator("[data-slot=scope-status]").first()).toContainText(/Trig|Auto/);
    await expect(page.locator("[data-slot=bench]")).toContainText("0x76");
  });

  test("loads without page errors", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));

    await page.goto("./");
    await page.waitForLoadState("networkidle");

    expect(errors).toEqual([]);
  });

  test("shows every section once it scrolls into view", async ({ page }) => {
    await page.goto("./");
    const sections = ["scenarios", "how", "components", "agents"];

    // Scrolling to a section runs its entrance animation
    const visible: string[] = [];
    for (const id of sections) {
      const section = page.locator(`#${id}`);
      await section.scrollIntoViewIfNeeded();
      await expect(section.getByRole("heading", { level: 2 })).toBeVisible();
      visible.push(id);
    }

    expect(visible).toEqual(sections);
  });

  test("prerenders the default scenario instead of streaming it late", async ({ request }) => {
    const html = await (await request.get("./")).text();

    // The power bench is in the HTML and no streamed boundary scripts are needed
    expect({
      block: html.includes('data-slot="power-bench"'),
      streamed: /\$R[SC]\(/.test(html),
    }).toEqual({ block: true, streamed: false });
  });

  test("switches scenarios", async ({ page }) => {
    await page.goto("./");

    await page.getByRole("tab", { name: "Weather station" }).click();

    await expect(page.locator("[data-slot=weather-station]")).toBeVisible();
  });

  test("renders a block in kiosk layout at 800 by 480", async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 480 });

    await page.goto("./kiosk/plant-monitor");

    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollHeight > document.documentElement.clientHeight ||
        document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overflow).toBe(false);
  });
});
