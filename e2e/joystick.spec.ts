import { expect, type Page, test } from "@playwright/test";

type PadWindow = Window & { stick: number[] | null };

async function openWithGamepad(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const state = window as unknown as PadWindow;
    state.stick = [0, 0];
    navigator.getGamepads = () =>
      [state.stick && { connected: true, axes: state.stick }] as unknown as (Gamepad | null)[];
  });
  await page.goto("./docs/components/joystick");
}

const setStick = (page: Page, stick: number[] | null) =>
  page.evaluate((value) => {
    (window as unknown as PadWindow).stick = value;
  }, stick);

test.describe("joystick", () => {
  test("stops when the gamepad is unplugged mid-push", async ({ page }) => {
    await openWithGamepad(page);
    const joystick = page.locator("[data-slot=joystick]").first();
    await setStick(page, [0, -1]);
    await expect(joystick).toHaveAttribute("data-source", "gamepad");

    await setStick(page, null);

    await expect(joystick).toHaveAttribute("data-source", "idle");
  });

  test("stops when the tab is hidden and its frames pause", async ({ page }) => {
    await openWithGamepad(page);
    const joystick = page.locator("[data-slot=joystick]").first();
    await setStick(page, [0, -1]);
    await expect(joystick).toHaveAttribute("data-source", "gamepad");

    await page.evaluate(async () => {
      window.requestAnimationFrame = () => 0;
      // The frame already queued still runs once here, which a real hidden tab would hold back.
      await new Promise((resolve) => setTimeout(resolve, 100));
      Object.defineProperty(document, "visibilityState", { value: "hidden" });
      document.dispatchEvent(new Event("visibilitychange"));
    });

    await expect(joystick).toHaveAttribute("data-source", "idle");
  });
});
