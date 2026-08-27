import { test, expect } from "@playwright/test";

// `next build` passing proves nothing about whether Tailwind emitted any CSS.
// A v3 config copied into a v4 project builds green and renders completely unstyled.
// So we assert a COMPUTED style on a sentinel element against the live deployment.
test("Tailwind actually produced CSS on the deployed page", async ({ page }) => {
  await page.goto("/");
  const sentinel = page.locator("[data-smoke-sentinel]");
  await expect(sentinel).toBeAttached();

  const styles = await sentinel.evaluate((el) => {
    const c = getComputedStyle(el);
    return { paddingTop: c.paddingTop, display: c.display, fontSize: c.fontSize };
  });

  // The sentinel carries Tailwind utilities. Unstyled HTML would give padding 0px.
  expect(styles.display).not.toBe("inline");
  expect(parseFloat(styles.paddingTop)).toBeGreaterThan(0);
});
