import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

// These invented passages are an independent retrieval oracle, not Hyprland advice.
export const pages = {
  "content/Configuring/Basics/Monitors.md": `---
title: Monitors
---
# Monitors
## General
The synthetic monitor resolution scale marker is amber-orbit-42.
Use hyprctl monitors to inspect the fixture display.
[Window rules](Window-Rules.md)
## Workspace assignment
The synthetic workspace monitor marker is violet-desk-7.
`,
  "content/Configuring/Basics/Window-Rules.md": `---
title: Window Rules
---
# Window Rules
The synthetic windowrule float opacity marker is copper-window-19.

\`\`\`bash
# Synthetic code heading:
echo "synthetic example, not a heading"
\`\`\`

${"A synthetic window rule uses float opacity for the demo window.\n".repeat(70)}
## Matching
The matching marker is glass-match-3.
## Workspace rules
The workspace rule marker is green-room-8.
[Monitors](Monitors.md)
`,
  "content/Hypr Ecosystem/xdg-desktop-portal-hyprland.md": `---
title: Desktop Portal
---
# Desktop Portal
## Screenshare
The synthetic xdg desktop portal screenshare marker is silver-screen-11.
`,
  "content/Plugins/Using-Plugins.md": `---
title: Using Plugins
---
# Using Plugins
## hyprpm
The synthetic hyprpm plugins marker is ruby-plugin-5.
`,
  "content/Nvidia/_index.md": `---
title: NVIDIA
---
# NVIDIA
## Environment
The synthetic nvidia wayland hyprland env GBM marker is blue-gpu-13.
`,
  "content/Input.mdx": `---
title: Input Devices
---
# Input Devices
## Keyboard
The keyboard kb_layout marker is pearl-key-2.
`,
};

export async function writeCorpus(root) {
  for (const [relative, body] of Object.entries(pages)) {
    const file = path.join(root, relative);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, body);
  }
}
