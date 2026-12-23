import { listRewindBackups, previewRewindBackup, restoreRewindBackup } from "./rewind-checkpoints.mjs";

const USAGE = `Usage, inside the worktree and with every Pi session in it closed:
  pi-webui rewind-backup                       List the states saved before each file restore
  pi-webui rewind-backup <name>                Show what putting that state back changes
  pi-webui rewind-backup <name> --apply <code> Put it back, with the code shown before`;

function describe(plan) {
  const sections = [
    ["Restore", plan.restored], ["Restore permissions of", plan.folders], ["Delete", plan.deleted],
    ["Keep (ignored by Git back then)", plan.kept], ["Reset staging of", plan.staged],
  ];
  // Quoted, so a control character in a file name cannot disguise the list.
  return sections.flatMap(([title, paths]) => paths.map((item) => `${title}: ${JSON.stringify(item)}`));
}

/** @returns the exit code */
export async function runRewindBackupCli(args, { cwd = process.cwd(), log = console.log, logError = console.error } = {}) {
  const [name, flag, token] = args;
  if (args.includes("--help") || args.includes("-h")) {
    log(USAGE);
    return 0;
  }
  if (args.length === 2 || args.length > 3 || (args.length === 3 && flag !== "--apply")) {
    logError(USAGE);
    return 2;
  }
  try {
    if (!name) {
      const backups = await listRewindBackups({ cwd });
      log(backups.length ? backups.map((backup) => `${backup.name}  ${new Date(backup.savedAt).toLocaleString()}`).join("\n") : "No saved states in this worktree.");
    } else if (!flag) {
      const plan = await previewRewindBackup({ cwd, name });
      const lines = describe(plan);
      log(lines.length ? lines.join("\n") : "The worktree already matches this state.");
      if (lines.length) log(`\nNothing has changed yet. To do this, run:\n  pi-webui rewind-backup ${name} --apply ${plan.token}`);
    } else {
      const result = await restoreRewindBackup({ cwd, name, token });
      log(`Restored ${result.restored} and deleted ${result.deleted} files. The state before this is saved as ${result.backupRef}.`);
    }
    return 0;
  } catch (error) {
    logError(error.message);
    return 1;
  }
}
