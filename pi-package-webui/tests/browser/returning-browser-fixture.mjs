import { test as base } from "@playwright/test";

export { expect } from "@playwright/test";

// Keep the layout itself under each test's control. The rollout suite starts
// with a clean context so it exercises the real first-visit dialog.
export async function newReturningContext(browser, options) {
  const context = await browser.newContext(options);
  await seedLayoutChoice(context);
  return context;
}

function seedLayoutChoice(context) {
  return context.addInitScript(() => localStorage.setItem("pi-webui-layout-choice-made-v1", "1"));
}

export const test = base.extend({
  context: async ({ context }, use) => {
    await seedLayoutChoice(context);
    await use(context);
  },
});
