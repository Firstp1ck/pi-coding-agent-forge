import { spawn } from "node:child_process";
import { access, constants, stat } from "node:fs/promises";
import path from "node:path";

// Only resolve fixed names on the server's absolute search path. A project
// folder must never supply a command through a relative PATH entry.
const editors = [
  ["zed", "Zed", ["zed", "zeditor"]],
  ["code", "VS Code", ["code"]],
  ["codium", "VSCodium", ["codium"]],
  ["cursor", "Cursor", ["cursor"]],
  ["sublime", "Sublime Text", ["subl"]],
  ["kate", "Kate", ["kate"]],
  ["windsurf", "Windsurf", ["windsurf"]],
];

async function findCommand(names, directories) {
  for (const directory of directories) {
    for (const name of names) {
      const candidate = path.join(directory, process.platform === "win32" ? `${name}.exe` : name);
      try {
        await access(candidate, constants.X_OK);
        if ((await stat(candidate)).isFile()) return candidate;
      } catch {
        // Missing or inaccessible entries are not launch options.
      }
    }
  }
}

export async function workspaceEditors(searchPath = process.env.PATH || "") {
  const directories = [...new Set(searchPath.split(path.delimiter).filter(entry => path.isAbsolute(entry)))];
  const files = process.platform === "darwin" ? "open" : process.platform === "win32" ? "explorer" : "xdg-open";
  const choices = await Promise.all([...editors, ["files", "Files", [files]]].map(async ([id, label, names]) => ({
    id, label, command: await findCommand(names, directories),
  })));
  return choices.filter(choice => choice.command);
}

export async function openWorkspaceEditor(target, body, makeHttpError) {
  const cwd = target.cwd;
  if (!cwd || !path.isAbsolute(cwd) || body.expectedCwd !== cwd) {
    throw makeHttpError(409, "The workspace folder changed. Choose the folder again.");
  }
  const editor = (await workspaceEditors()).find(choice => choice.id === body.editor);
  if (!editor) throw makeHttpError(400, "This editor is unavailable. Select another application.");
  const folder = await stat(cwd).catch(() => null);
  if (!folder?.isDirectory()) throw makeHttpError(409, "The workspace folder is unavailable.");
  if (target.tab && target.tab.cwd !== cwd) throw makeHttpError(409, "The workspace folder changed.");
  try {
    const child = spawn(editor.command, [cwd], { detached: true, stdio: "ignore", windowsHide: true });
    await new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("spawn", resolve);
    });
    child.unref();
  } catch {
    throw makeHttpError(500, `Could not start ${editor.label}. Check the installation and try again.`);
  }
  return { editor: editor.id };
}
