import assert from 'node:assert/strict';
import test from 'node:test';
import { pacedNpmFetch } from './npm-downloads.mjs';

test('npm requests share the same cooldown and do not forward caller credentials', async () => {
  const events = [];
  const request = pacedNpmFetch(async (url, options) => {
    events.push(url);
    assert.equal(options.headers, undefined);
    assert.equal(options.redirect, 'error');
    assert.ok(options.signal instanceof AbortSignal);
    if (events.length === 1) return new Response('', {status: 429, headers: {'Retry-After': '7'}});
    return Response.json({url});
  }, async ms => events.push(ms));
  const replies = await Promise.all([request('a'), request('b')]);
  assert.deepEqual(events.slice(0, 5), ['a', 7000, 'a', 3200, 'b']);
  assert.ok(replies.every(response => response.ok));
});

test('npm backoff has a shared retry budget and respects long cooldowns', async () => {
  for (const [retry, attempts] of [['1', 4], ['600', 1]]) {
    let calls = 0;
    const request = pacedNpmFetch(async () => {
      calls++;
      return new Response('', {status: 429, headers: {'Retry-After': retry}});
    }, async () => {});
    assert.equal((await request('a')).status, 429);
    await assert.rejects(request('b'), /budget exhausted/);
    assert.equal(calls, attempts);
  }
});
