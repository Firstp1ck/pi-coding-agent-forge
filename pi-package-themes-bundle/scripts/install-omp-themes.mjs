#!/usr/bin/env node
import { constants } from "node:fs";
import { copyFile, lstat, mkdir, readFile, readdir } from "node:fs/promises";
import path from "node:path";

const [directory, ...extra] = process.argv.slice(2);
const usage = "Usage: firstpick-omp-themes <OMP-custom-themes-directory>";
if ((directory === "--help" || directory === "-h") && extra.length === 0) {
  console.log(usage);
} else if (!directory || directory.startsWith("-") || extra.length) {
  console.error(usage);
  process.exitCode = 1;
} else {
  try {
    const source = new URL("../omp-themes/", import.meta.url);
    const files = (await readdir(source)).filter((file) => file.endsWith(".json")).sort();
    const pending = [];
    // Check the whole catalog before copying; never replace custom palettes or symlinks.
    for (const file of files) {
      const destination = path.resolve(directory, file);
      let stat;
      try {
        stat = await lstat(destination);
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
      if (!stat) {
        pending.push(file);
      } else if (!stat.isFile() || !(await readFile(destination)).equals(await readFile(new URL(file, source)))) {
        throw new Error(`Refusing to replace ${destination}. Back it up and move it aside before installing.`);
      }
    }
    await mkdir(directory, { recursive: true });
    for (const file of pending) {
      await copyFile(new URL(file, source), path.resolve(directory, file), constants.COPYFILE_EXCL);
    }
    console.log(JSON.stringify({ directory: path.resolve(directory), installed: pending.length, themes: files.map((file) => file.slice(0, -5)) }));
  } catch (error) {
    console.error(`Theme installation failed: ${error.message}`);
    process.exitCode = 1;
  }
}
