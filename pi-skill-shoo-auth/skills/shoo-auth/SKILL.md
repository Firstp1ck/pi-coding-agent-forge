---
name: shoo-auth
description: Add, review or debug Shoo (shoo.dev) Google sign-in, including @shoojs/react, @shoojs/auth, hosted shoo.js, Convex custom JWT, callbacks, sessions, and server-side id_token verification. Not for other auth providers.
license: MIT
---

# Shoo Auth

The browser part of Shoo is a few lines. Most mistakes are on the server: accepting a token that was issued to another app, or trusting an identity that only the browser checked.

Facts here were checked against the live docs on 2026-12-21, for `@shoojs/auth` and `@shoojs/react` 0.3.0. The service is young and changes. Compare the installed version, and read the matching page of `https://docs.shoo.dev/docs` before a production decision. If the docs disagree with this skill, follow the docs and say so.

## Does Shoo fit?

- Google accounts only. No passwords, SAML, SCIM or other providers.
- It is not a full OpenID Connect provider: no `nonce`, userinfo or refresh tokens. Do not configure it in a generic OIDC login library.
- The origin is the app. `https://www.example.com` and `https://example.com` give the same person two different user IDs, and moving to a new domain changes every ID. Settle the production origin before storing users.
- For business-critical login, name the dependence on a small external service as a risk for the user to accept.

## Choose the path

| App | Use |
| --- | --- |
| React, Next.js | `useShooAuth()` from `@shoojs/react`, once, in a shared client provider |
| Static page | `https://shoo.dev/shoo.js` and `window.Shoo` |
| Other browser app | `createShooAuth()` from `@shoojs/auth` |
| Convex | `createShooConvexAuth()` plus the provider config below |
| Backend with its own sessions | Exchange the code on the server and issue your own cookie, so the browser never holds the token |

The callback must be a real route: the npm packages default to `/auth/callback`, the hosted script to `/shoo/callback`. The route needs an SPA rewrite in production and must not carry a query string of its own. Load only one SDK copy per page.

Leave `requestPii` off unless the app needs `email`, `name` or `picture`. With consent the token also contains `pii_sub`, which is the same in every app. Use `pairwise_sub` as the user key, never `email` or `pii_sub`.

## Verify on the server

Never authorize from `identity.userId`, localStorage, or `decodeIdentityClaims()` alone. A user can put anything there. In JavaScript, use the package's verifier:

```ts
import { createShooVerifier } from "@shoojs/auth/server";

const appOrigin = process.env.APP_ORIGIN;
if (!appOrigin) throw new Error("APP_ORIGIN is not set");

export const verifyShooToken = createShooVerifier({
  appOrigin,
  allowLocalhost: process.env.NODE_ENV !== "production",
});
// const { userId } = await verifyShooToken(token)
```

Take the origin from deployment config, never from the `Host` header, and accept exactly one origin per backend. A failed check throws `ShooVerificationError`: deny in every case, with 401 for `invalid_token`, `expired` and `revoked`, and 503 for `unavailable`.

In another language, check all of these:

| Check | Required value |
| --- | --- |
| Signature | ES256 only, key from `https://shoo.dev/.well-known/jwks.json`; never copy a key |
| `iss` | `https://shoo.dev` |
| `aud` | Exactly `origin:` plus the app origin, for example `origin:https://app.example.com` |
| `exp`, `iat` | Present and valid |
| `sub` | Non-empty and equal to `pairwise_sub` |

**Convex:** `applicationID` is required. Without it Convex skips the audience check and accepts a token issued to any Shoo app.

```ts
{
  type: "customJwt",
  issuer: "https://shoo.dev",
  jwks: "https://shoo.dev/.well-known/jwks.json",
  algorithm: "ES256",
  applicationID: `origin:${new URL(appOrigin).origin}`,
}
```

## Expiry and revocation

Tokens are short: five minutes on the hosted service, up to an hour on a self-hosted one, so read `exp`. There is no silent refresh. Show a "Sign in again" button for the `expired` status instead of redirecting in the background.

Signing out or disconnecting the app does not stop a copied token before `exp`, and the browser's session monitor does not protect the backend. For payments, deletes and permission changes, use a second verifier with `authorizationCheck: "required"`, and deny when Shoo does not answer. A session cookie issued by the app has its own lifetime that Shoo cannot end.

## Debug

| Symptom | Check first |
| --- | --- |
| Audience rejected | Scheme, host and port of `APP_ORIGIN` against the page's origin |
| 404 after Google | Callback route or SPA rewrite missing |
| No identity after the callback | Different `storageKey` or `callbackPath`, two SDK copies, another tab, or more than 10 minutes since the start |
| "Invalid or expired identity token" right after sign-in | Device clock |
| Convex sees no user | `APP_ORIGIN` set in that deployment and config pushed again |
| Works on localhost only | Production has its own origin, and its own user IDs |

## Test and report

Test the rejections as well as the success: wrong audience, changed signature, expired token. For Convex, sign in from a second port and confirm that no user appears. A successful sign-in does not show that verification works.

A live sign-in contacts Shoo and Google with a real account, so leave it to the user unless they asked for it. Do not log, paste, persist, or commit raw `id_token`s or callback URLs with a code.

Lead the report with what is protected and what is not, then the tests run and those left for the user.

For client options, claims, endpoints and a `jose` verifier, read [references/shoo-docs-summary.md](references/shoo-docs-summary.md).
