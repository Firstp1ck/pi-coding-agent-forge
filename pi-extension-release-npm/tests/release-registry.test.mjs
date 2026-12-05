import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  directRegistryOrigin,
  fetchDirectManifest,
  fetchDirectTarball,
  hasCustomHttpEnv,
  hasCustomHttpNpmrc,
} from '../release/registry.mjs';

await test('directRegistryOrigin accepts only canonical HTTPS registry.npmjs.org', () => {
  assert.equal(directRegistryOrigin('https://registry.npmjs.org/'), 'https://registry.npmjs.org');
  assert.equal(directRegistryOrigin('https://registry.npmjs.org'), 'https://registry.npmjs.org');
  assert.equal(directRegistryOrigin('https://registry.npmjs.org:443/'), 'https://registry.npmjs.org');
  for (const rejected of [
    'http://registry.npmjs.org/',
    'https://registry.npmjs.org:8443/',
    'https://user:pass@registry.npmjs.org/',
    'https://registry.npmjs.org/custom',
    'https://registry.npmjs.org/?foo=1',
    'https://registry.npmjs.org/#frag',
    'https://registry.example.test/',
    'not-a-url',
    null,
  ]) {
    assert.equal(directRegistryOrigin(rejected), null, String(rejected));
  }
});

await test('hasCustomHttpEnv and hasCustomHttpNpmrc detect proxy, CA, and strict-ssl overrides', () => {
  assert.equal(hasCustomHttpEnv({ PATH: '/usr/bin', npm_config_strict_ssl: 'true' }), false);
  for (const env of [
    { HTTPS_PROXY: 'http://proxy.internal:8080' },
    { http_proxy: 'http://proxy.internal:8080' },
    { npm_config_proxy: 'http://proxy.internal:8080' },
    { npm_config_cafile: '/etc/ssl/corp.pem' },
    { NODE_EXTRA_CA_CERTS: '/etc/ssl/corp.pem' },
    { npm_config_strict_ssl: 'false' },
    { NPM_CONFIG_STRICT_SSL: '0' },
  ]) {
    assert.equal(hasCustomHttpEnv(env), true, JSON.stringify(env));
  }

  assert.equal(hasCustomHttpNpmrc('# proxy=http://ignored\n; cafile=/ignored\nregistry=https://registry.npmjs.org/\n//registry.npmjs.org/:_authToken=secret\nstrict-ssl=true\n'), false);
  for (const content of [
    'proxy=http://proxy.internal:8080\n',
    'https-proxy = http://proxy.internal:8080\n',
    'cafile=/etc/ssl/corp.pem\n',
    'ca=-----BEGIN CERTIFICATE-----\n',
    'strict-ssl=false\n',
    'strict-ssl = 0\n',
  ]) {
    assert.equal(hasCustomHttpNpmrc(content), true, content);
  }
});

await test('fetchDirectManifest validates shape, handles exact-version 404 safely, and falls back on uncertainty', async () => {
  const validManifest = {
    name: '@scope/pkg',
    version: '1.2.3',
    dist: { integrity: 'sha512-abc', tarball: 'https://registry.npmjs.org/@scope/pkg/-/pkg-1.2.3.tgz' },
  };
  let lastUrl;
  const hit = await fetchDirectManifest('https://registry.npmjs.org/', '@scope/pkg', 'latest', {
    fetch: async url => {
      lastUrl = url;
      return new Response(JSON.stringify(validManifest), { status: 200 });
    },
  });
  assert.equal(lastUrl, 'https://registry.npmjs.org/%40scope%2Fpkg/latest');
  assert.deepEqual(hit, { hit: true, value: validManifest });

  // 404 on /latest must NEVER return hit:true (could be a private package needing auth).
  const latest404 = await fetchDirectManifest('https://registry.npmjs.org/', '@scope/pkg', 'latest', {
    allowVersionNotFound: true,
    fetch: async () => new Response('"Not Found"', { status: 404 }),
  });
  assert.deepEqual(latest404, { hit: false });

  // Exact version 404 with "version not found" returns definitive null only when allowed.
  const versionMissing = await fetchDirectManifest('https://registry.npmjs.org/', '@scope/pkg', '9.9.9', {
    allowVersionNotFound: true,
    fetch: async () => new Response('"version not found: 9.9.9"', { status: 404 }),
  });
  assert.deepEqual(versionMissing, { hit: true, value: null });

  const generic404 = await fetchDirectManifest('https://registry.npmjs.org/', '@scope/pkg', '9.9.9', {
    allowVersionNotFound: true,
    fetch: async () => new Response('"Not Found"', { status: 404 }),
  });
  assert.deepEqual(generic404, { hit: false });

  // Mismatched identity, missing integrity, HTTP errors, and network failures all fall back.
  for (const response of [
    new Response(JSON.stringify({ ...validManifest, name: '@other/pkg' }), { status: 200 }),
    new Response(JSON.stringify({ ...validManifest, dist: {} }), { status: 200 }),
    new Response(JSON.stringify([validManifest]), { status: 200 }),
    new Response('not json', { status: 200 }),
    new Response('error', { status: 503 }),
  ]) {
    const res = await fetchDirectManifest('https://registry.npmjs.org/', '@scope/pkg', 'latest', {
      fetch: async () => response,
    });
    assert.deepEqual(res, { hit: false });
  }

  // Cancellation propagates immediately without falling back.
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    fetchDirectManifest('https://registry.npmjs.org/', '@scope/pkg', 'latest', { signal: controller.signal }),
    error => error.cancelled === true,
  );
});

await test('fetchDirectTarball enforces origin, integrity presence, size bounds, and cancellation', async () => {
  const payload = Buffer.from('synthetic-tgz-bytes');
  const dist = { integrity: 'sha512-abc' };
  const ok = await fetchDirectTarball(
    'https://registry.npmjs.org/@scope/pkg/-/pkg-1.0.0.tgz',
    'https://registry.npmjs.org/',
    dist,
    { fetch: async () => new Response(payload, { status: 200 }) },
  );
  assert.equal(ok.hit, true);
  assert.deepEqual(ok.bytes, payload);

  // Reject cross-origin, non-HTTPS, missing integrity, oversized, and non-200 responses.
  assert.deepEqual(await fetchDirectTarball('https://evil.example.test/pkg.tgz', 'https://registry.npmjs.org/', dist, { fetch: async () => assert.fail('must not fetch cross-origin') }), { hit: false });
  assert.deepEqual(await fetchDirectTarball('http://registry.npmjs.org/pkg.tgz', 'https://registry.npmjs.org/', dist, { fetch: async () => assert.fail('must not fetch http') }), { hit: false });
  assert.deepEqual(await fetchDirectTarball('https://registry.npmjs.org/pkg.tgz', 'https://registry.npmjs.org/', {}, { fetch: async () => assert.fail('must not fetch without integrity') }), { hit: false });
  assert.deepEqual(await fetchDirectTarball('https://registry.npmjs.org/pkg.tgz', 'https://registry.npmjs.org/', dist, {
    maxBytes: 4,
    fetch: async () => new Response(payload, { status: 200 }),
  }), { hit: false });
  assert.deepEqual(await fetchDirectTarball('https://registry.npmjs.org/pkg.tgz', 'https://registry.npmjs.org/', dist, {
    fetch: async () => new Response('unauthorized', { status: 401 }),
  }), { hit: false });

  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    fetchDirectTarball('https://registry.npmjs.org/pkg.tgz', 'https://registry.npmjs.org/', dist, { signal: controller.signal }),
    error => error.cancelled === true,
  );
});
