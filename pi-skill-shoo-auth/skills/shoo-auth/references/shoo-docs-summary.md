# Shoo reference

Snapshot: 2026-12-21, `@shoojs/auth` and `@shoojs/react` 0.3.0. Source: `https://docs.shoo.dev/docs`. The pages used are `how-it-works`, `identity`, `tokens-and-sessions`, `server-verification`, `server-sign-in`, `convex`, `api-reference/shoo-auth` and `api-reference/shoo-react`.

## Changed since older examples

- `createShooVerifier` from `@shoojs/auth/server` replaces a hand-written verifier.
- Convex `applicationID` is required, not optional.
- `returnToStorageKey` and `consumeReturnTo` have no effect. Remove them.
- `useShooAuth()` returns `status`: `loading`, `signed_in`, `signed_out` or `expired`. Render from it.
- A sign-in started with an older SDK cannot finish with 0.3.0.

## Flow

```text
client_id = aud = "origin:" + new URL(redirect_uri).origin
```

Authorization code with PKCE, S256 only. The verifier is in `sessionStorage` of the tab that started. Codes are single use and expire after 2 minutes; a started sign-in expires after 10. The callback URL must use `https:`, or `http:` on localhost, `127.0.0.1` or `::1`, and has no query, fragment or credentials.

| Method | Endpoint | Use |
| --- | --- | --- |
| GET | `/authorize` | Start sign-in |
| POST | `/token` | Exchange a code for an `id_token` |
| POST | `/session/check` | Ask whether the token and approval are still valid |
| GET | `/.well-known/jwks.json` | Signing keys |
| GET | `/.well-known/openid-configuration` | Discovery |
| GET | `/me` | The user's connected apps, logout, deletion |

Read-only check: `curl -fsS https://shoo.dev/.well-known/openid-configuration`.

## `@shoojs/react`

`useShooAuth()` returns `status`, `identity`, `claims` (not verified), `sessionState`, `loading`, `error`, `signIn`, `clearIdentity`, `checkSession`, `handleCallback`, `refreshIdentity`, `authClient`.

Options: those of `createShooAuth`, plus `autoHandleCallback` (`true`), `autoSessionMonitor` (`true`) and `sessionMonitorIntervalMs` (`60000`). Each mounted hook runs its own monitor, so call it once and share the result. `signIn()` can reject, for example when `sessionStorage` is not writable; catch it and render `error`.

`createShooConvexAuth({ callbackPath })` returns `useAuth`, `signIn` and `signOut`. Pass `useAuth` to `ConvexProviderWithAuth`. In functions, `identity.subject` is the `pairwise_sub`. Set `APP_ORIGIN` in each Convex deployment before pushing the config. Convex checks tokens offline.

## `@shoojs/auth` in the browser

| Option | Default |
| --- | --- |
| `shooBaseUrl` | `https://shoo.dev` |
| `callbackPath` | `/auth/callback` |
| `requestPii` | `false` |
| `storageKey` | `shoo_identity` (localStorage) |
| `pkceStorageKey` | `shoo_pkce` (sessionStorage) |
| `fallbackPath` | `/` |

- `startSignIn({ requestPii?, returnTo? })`: `returnTo` is a same-origin path.
- `handleCallback()`: exchanges, stores, cleans the URL and navigates. Returns `null` without callback parameters; throws on denial, wrong state or expiry.
- `finishSignIn()`: the same without navigation.
- `getIdentity()`, `subscribe(listener)`, `clearIdentity()`, `decodeIdentityClaims()` (display only).
- `checkSession()`: `active`, `login_required` with `revoked`, `expired` or `invalid_token`, or `unsupported`.
- `startSessionMonitor({ onLoginRequired })`.

The hosted script `https://shoo.dev/shoo.js` provides `window.Shoo.startSignIn()`, `getIdentity()` and `clearIdentity()`.

## Claims

Always: `iss`, `aud`, `sub`, `pairwise_sub`, `iat`, `exp`, `jti`. `jti` is not replay protection. After profile consent: `email`, `email_verified`, `name`, `picture`, `pii_sub`.

`pairwise_sub` starts with `ps_`; treat it as opaque. It is stable per user and origin, and changes when the user deletes the Shoo account and signs up again. To move domains, link old and new IDs while the user is signed in on both. Do not link by email alone.

## Verify with `jose`

For a JavaScript runtime that cannot use `@shoojs/auth/server`:

```ts
import { createRemoteJWKSet, jwtVerify } from "jose";

const jwks = createRemoteJWKSet(new URL("https://shoo.dev/.well-known/jwks.json"));

export async function verifyShooToken(token: string, appOrigin: string) {
  const audience = `origin:${new URL(appOrigin).origin}`;
  const { payload } = await jwtVerify(token, jwks, {
    issuer: "https://shoo.dev",
    audience,
    algorithms: ["ES256"],
    requiredClaims: ["sub", "pairwise_sub", "exp", "iat", "jti"],
  });
  // jose also accepts an audience list that merely contains ours.
  if (payload.aud !== audience || !payload.sub || payload.sub !== payload.pairwise_sub) {
    throw new Error("Invalid Shoo claims");
  }
  if (payload.iat! > Date.now() / 1000 + 60 || payload.exp! <= payload.iat!) {
    throw new Error("Invalid Shoo token times");
  }
  return payload;
}
```

## Online check without the helper

```text
POST https://shoo.dev/session/check
Authorization: Bearer <token>
Origin: https://app.example.com
```

Allow only for status 200 with `{ "status": "active" }`. Deny on 401, on any other answer and on a timeout. Do not follow redirects with the token.
