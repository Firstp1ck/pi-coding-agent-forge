const DEFAULT_DIRECT_HOSTS = new Set(['registry.npmjs.org']);
const MAX_MANIFEST_BYTES = 16 * 1024 * 1024;
const MAX_ERROR_BYTES = 64 * 1024;
const MAX_TARBALL_BYTES = 256 * 1024 * 1024;

export function hasCustomHttpEnv(env = process.env) {
  for (const [key, value] of Object.entries(env)) {
    if (!value) continue;
    if (/^(?:(?:http|https|all)_proxy|npm_config_(?:proxy|https?[_-]proxy|ca|cafile)|node_extra_ca_certs)$/i.test(key)) {
      return true;
    }
    if (/^npm_config_strict[_-]ssl$/i.test(key) && /^(?:false|0)$/i.test(String(value).trim())) {
      return true;
    }
  }
  return false;
}

export function hasCustomHttpNpmrc(content) {
  for (const rawLine of String(content ?? '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) continue;
    if (/^(?:https?-)?proxy\s*=/i.test(line) || /^ca(?:file)?\s*=/i.test(line) || /^strict-ssl\s*=\s*(?:false|0)\b/i.test(line)) {
      return true;
    }
  }
  return false;
}

/** Return the normalized direct-fetch origin for public npmjs.org registries, or null otherwise. */
export function directRegistryOrigin(registry, { allowedHosts = DEFAULT_DIRECT_HOSTS } = {}) {
  if (typeof registry !== 'string') return null;
  let parsed;
  try { parsed = new URL(registry); } catch { return null; }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port || parsed.search || parsed.hash) return null;
  if (parsed.pathname !== '/' && parsed.pathname !== '') return null;
  if (!allowedHosts.has(parsed.hostname)) return null;
  return parsed.origin;
}

async function readBoundedBytes(response, maxBytes, signal) {
  const headerLength = response.headers?.get?.('content-length');
  if (headerLength !== null && headerLength !== undefined) {
    const declared = Number(headerLength);
    if (Number.isFinite(declared) && declared > maxBytes) {
      await response.body?.cancel?.().catch(() => {});
      throw new Error('Registry response exceeded size limit');
    }
  }
  if (!response.body?.getReader) {
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > maxBytes) throw new Error('Registry response exceeded size limit');
    return bytes;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      signal?.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
      total += chunk.length;
      if (total > maxBytes) throw new Error('Registry response exceeded size limit');
      chunks.push(chunk);
    }
    return Buffer.concat(chunks, total);
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  }
}

function cancelledError() {
  return Object.assign(new Error('Release cancelled'), { cancelled: true });
}

/**
 * Fast-path registry metadata lookup using Node's pooled HTTP client.
 * Returns `{ hit: true, value }` on a definitive answer or `{ hit: false }`
 * whenever the caller must fall back to `npm view` (private packages,
 * unpublished packages, custom registries, auth/network/proxy issues).
 */
export async function fetchDirectManifest(registry, name, version, {
  signal,
  fetch = globalThis.fetch,
  allowVersionNotFound = false,
  timeout = 30_000,
  allowedHosts = DEFAULT_DIRECT_HOSTS,
} = {}) {
  if (signal?.aborted) throw cancelledError();
  const origin = directRegistryOrigin(registry, { allowedHosts });
  if (!origin || !name || !version) return { hit: false };
  const url = `${origin}/${encodeURIComponent(name)}/${encodeURIComponent(version)}`;
  const deadline = AbortSignal.timeout(timeout);
  const combined = signal ? AbortSignal.any([signal, deadline]) : deadline;
  try {
    const response = await fetch(url, {
      signal: combined,
      redirect: 'error',
      headers: {
        accept: 'application/json',
        'cache-control': 'no-cache',
        pragma: 'no-cache',
      },
    });
    if (response.status === 200) {
      const raw = await readBoundedBytes(response, MAX_MANIFEST_BYTES, combined);
      const data = JSON.parse(raw.toString('utf8'));
      if (
        !data || typeof data !== 'object' || Array.isArray(data) ||
        data.name !== name || typeof data.version !== 'string' ||
        (version !== 'latest' && data.version !== version) ||
        (!data.dist?.integrity && !data.dist?.shasum)
      ) {
        return { hit: false };
      }
      return { hit: true, value: data };
    }
    if (response.status === 404 && allowVersionNotFound && version !== 'latest') {
      const raw = await readBoundedBytes(response, MAX_ERROR_BYTES, combined);
      if (/version not found/i.test(raw.toString('utf8'))) {
        return { hit: true, value: null };
      }
      return { hit: false };
    }
    await response.body?.cancel?.().catch(() => {});
    return { hit: false };
  } catch {
    if (signal?.aborted) throw cancelledError();
    return { hit: false };
  }
}

/**
 * Fast-path remote tarball download over Node's pooled HTTP client.
 * Enforces same-origin HTTPS and size bounds; callers still verify cryptographic
 * integrity and manifest identity on the returned compressed bytes.
 */
export async function fetchDirectTarball(tarballUrl, registry, dist, {
  signal,
  fetch = globalThis.fetch,
  timeout = 120_000,
  maxBytes = MAX_TARBALL_BYTES,
  allowedHosts = DEFAULT_DIRECT_HOSTS,
} = {}) {
  if (signal?.aborted) throw cancelledError();
  const origin = directRegistryOrigin(registry, { allowedHosts });
  if (!origin || typeof tarballUrl !== 'string' || (!dist?.integrity && !dist?.shasum)) {
    return { hit: false };
  }
  let parsed;
  try { parsed = new URL(tarballUrl); } catch { return { hit: false }; }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.origin !== origin) {
    return { hit: false };
  }
  const deadline = AbortSignal.timeout(timeout);
  const combined = signal ? AbortSignal.any([signal, deadline]) : deadline;
  try {
    const response = await fetch(parsed.href, {
      signal: combined,
      redirect: 'error',
      headers: { 'cache-control': 'no-cache' },
    });
    if (response.status !== 200) {
      await response.body?.cancel?.().catch(() => {});
      return { hit: false };
    }
    const bytes = await readBoundedBytes(response, maxBytes, combined);
    return { hit: true, bytes };
  } catch {
    if (signal?.aborted) throw cancelledError();
    return { hit: false };
  }
}
