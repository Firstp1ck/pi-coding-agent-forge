import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const [base, out, playwright, agent] = process.argv.slice(2);
const { chromium } = await import(pathToFileURL(playwright).href);
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', headless: true, args: ['--no-sandbox', '--disable-background-networking'], env: process.env });
const events = [];
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.on('response', async res => {
    if (res.url().includes('/api/') && !res.url().includes('/api/events')) {
      try { events.push({ url: res.url(), status: res.status(), body: await res.text() }); } catch {}
    }
  });
  await page.goto(base);
  await page.locator('#promptInput').waitFor({ state: 'visible' });
  await page.waitForTimeout(1500);
  await page.locator('#promptInput').fill('REMOTE_BROWSER_INPUT_721');
  await page.waitForFunction(() => !document.querySelector('#sendButton').disabled);
  await Promise.all([page.waitForRequest(r => new URL(r.url()).pathname === '/api/prompt', { timeout: 10000 }), page.locator('#sendButton').click()]);
  await page.getByText('REMOTE_BROWSER_ORACLE_721', { exact: true }).first().waitFor({ timeout: 25000 });
  await page.screenshot({ path: path.join(out, 'browser-prompt.png'), fullPage: true });
  const status = await (await page.request.get(base+'/api/webui-status?detailed=1')).json();
  assert.equal(status.data.agent, agent);
  const tab = status.data.tabs[0].id;
  const catalog = await (await page.request.get(base+'/api/commands?tab='+tab)).json();
  assert.ok(catalog.data.commands.some(x => x.name === 'remote'), 'actual host dispatches /remote');
  for (const action of ['status', 'refresh']) {
    await page.locator('#promptInput').fill(`/remote ${action} --port ${new URL(base).port}`);
    await page.locator('#sendButton').click();
    const expected = action === 'status' ? 'Pi Remote WebUI status' : 'Run /remote to open LAN access';
    await page.getByText(expected, { exact: false }).first().waitFor({ timeout: 12000 });
    await page.screenshot({ path: path.join(out, 'browser-'+action+'.png'), fullPage: true });
  }
  await writeFile(path.join(out,'browser-dom.txt'),await page.locator('body').innerText());
  const state = await (await page.request.get(base+'/api/state?tab='+tab)).json();
  assert.equal(state.data.isStreaming,false);
  await writeFile(path.join(out,'browser-result.json'),JSON.stringify({status,catalog,state,events},null,2));
} finally {
  for (const context of browser.contexts()) for (const page of context.pages()) {
    await writeFile(path.join(out, 'browser-final-dom.txt'), await page.locator('body').innerText()).catch(() => {});
    await page.screenshot({ path: path.join(out, 'browser-final.png'), fullPage: true }).catch(() => {});
  }
  await writeFile(path.join(out,'browser-http.json'),JSON.stringify(events,null,2));
  await browser.close();
}
