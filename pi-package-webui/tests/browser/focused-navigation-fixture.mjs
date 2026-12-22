import { expect } from '@playwright/test';

export async function navigateFocused(page, destination, act = async (_label, action) => action()) {
  const dialog = page.getByRole('dialog', { name: 'Settings', exact: true });
  if (await dialog.isVisible()) {
    if (destination === 'Settings') return;
    await act('close Settings', () => dialog.getByRole('button', { name: 'Close settings' }).click());
  }
  if (destination === 'Settings') {
    const gear = page.locator('.terminal-settings-button');
    if (await gear.isVisible()) {
      await act('open Settings', () => gear.click());
    } else {
      await act('open All tools', () => page.getByRole('navigation', { name: 'Workspace destinations' }).getByRole('button', { name: 'All tools', exact: true }).click());
      await act('find Settings', () => page.getByRole('searchbox', { name: 'Search all tools' }).fill('Settings'));
      await act('open Settings', () => page.locator('#shellToolsLauncher button.tools-launcher-action[aria-label="Settings"]').click());
    }
    await expect(page.locator('#focusedWorkspace')).toHaveAttribute('data-destination', 'settings');
    return;
  }
  if (destination === 'Project' || destination === 'Activity') {
    const inspector = page.getByRole('button', { name: 'Inspector', exact: true });
    if (await inspector.getAttribute('aria-expanded') !== 'true') {
      await act('open Inspector', () => inspector.click());
    }
    const tab = page.getByRole('tablist', { name: 'Inspector destinations', exact: true })
      .getByRole('tab', { name: destination, exact: true });
    await expect(tab).toBeVisible();
    if (await tab.getAttribute('aria-selected') !== 'true') {
      await act(`open ${destination}`, () => tab.click());
    }
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    return;
  }
  await act(`open ${destination}`, () => page.getByRole('navigation', { name: 'Workspace destinations' })
    .getByRole('button', { name: destination, exact: true }).click());
}
