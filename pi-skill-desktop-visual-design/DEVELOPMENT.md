# Development guide: Desktop Visual Design

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Verification

Run `npm test` in this package. For OMP 19.2.1 delivery, use an isolated HOME, XDG configuration and working directory. Run `omp plugin link /path/to/pi-skill-desktop-visual-design`, then `omp read skill://desktop-visual-design` and inspect the delivered instructions. This checks delivery, not model compliance.
