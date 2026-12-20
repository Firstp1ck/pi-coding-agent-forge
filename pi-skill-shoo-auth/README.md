# Shoo Authentication

Add or troubleshoot Google sign-in through Shoo in a browser application.

## Helpful when

- You are adding Shoo sign-in to a new app.
- The sign-in callback or session check fails.
- The browser and server disagree about whether a user is signed in.

## What to share with Pi

- The relevant app and server code
- The exact sign-in problem or desired flow
- Error messages with secrets removed

## Try asking

> Help me add Shoo Google sign-in to this app. Check the callback, session handling, and server-side identity verification.

## What you’ll get

- A clear sign-in flow
- Likely causes for broken authentication
- Implementation or fix steps with checks

## Keep in mind

The shipped workflow identifies itself as a draft. Review it before installing or linking it into an automatically discovered skill library. Verify current Shoo documentation and adoption risk before production use, and never paste passwords, private keys, or live access tokens into the request.

## Install

```bash
pi install npm:@firstpick/pi-skill-shoo-auth
```

Start a fresh Pi session and ask it to use `shoo-auth` for the request above.

For Oh My Pi, after reviewing the draft, link a local checkout:

```bash
omp plugin link /path/to/pi-skill-shoo-auth
omp read skill://shoo-auth
```

The link applies to your user account across projects. Keep the checkout available and start a fresh OMP session. The read command displays the instructions without running sign-in. First ask for a fit and safety review before requesting auth changes.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for advanced usage, configuration, compatibility, and limitations.

## Related packages

[Frontend Design](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-frontend-design/README.md) · [Code Security](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-code-security/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
