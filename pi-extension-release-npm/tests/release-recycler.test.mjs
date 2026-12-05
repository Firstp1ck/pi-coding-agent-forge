import assert from 'node:assert/strict';
import { chmod, lstat, mkdir, mkdtemp, readFile, readdir, readlink, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { WorkspaceRecycler, isolateGit, removeOwnedTree, snapshot } from '../release/workspace.mjs';

await test('WorkspaceRecycler resets mutations, forged mtimes, deletions, readonly dirs, symlinks, external files, and Git worktree', async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), 'release-recycler-'));
  const source = path.join(temporary, 'source');
  const outside = path.join(temporary, 'outside');
  const scratch = path.join(temporary, 'scratch');
  const captured = path.join(scratch, 'context-0');
  const capturedExt = path.join(scratch, 'context-external-0');
  const recycler = new WorkspaceRecycler(scratch);
  try {
    await mkdir(path.join(source, 'pkg'), { recursive: true });
    await mkdir(path.join(source, 'sibling/nested'), { recursive: true });
    await mkdir(path.join(source, '.git'), { recursive: true });
    await mkdir(outside, { recursive: true });
    await writeFile(path.join(source, '.git/config'), '[core]\n\tbare = false\n');
    await writeFile(path.join(source, 'pkg/index.js'), 'original-1234');
    await writeFile(path.join(source, 'pkg/delete-me.txt'), 'keep me');
    await writeFile(path.join(source, 'pkg/replace-with-dir.txt'), 'file content');
    await writeFile(path.join(source, 'sibling/nested/data.txt'), 'nested data');
    await writeFile(path.join(outside, 'resource.txt'), 'external original');
    await symlink(path.join(source, 'sibling/nested/data.txt'), path.join(source, 'pkg/internal-link'));
    await symlink(outside, path.join(source, 'pkg/external-link'));
    await mkdir(scratch, { recursive: true });

    await snapshot(source, captured, { filter: () => true, externalRoot: capturedExt });
    await isolateGit(source, captured, () => true);

    const ws0 = path.join(scratch, 'workspace-0');
    const ext0 = path.join(scratch, 'external-0');
    const state0 = await recycler.acquire({ context: 'ctx', captured, destination: ws0, externalRoot: ext0, filter: () => true });
    assert.equal(await readlink(path.join(ws0, 'pkg/internal-link')), path.join(ws0, 'sibling/nested/data.txt'));
    assert.match(await readFile(path.join(ws0, '.git/config'), 'utf8'), new RegExp(ws0.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));

    // Perform every category of mutation in workspace-0:
    // 1. Same-size overwrite WITH forged mtime restored to original (tests ctimeNs detection!).
    const indexPath = path.join(ws0, 'pkg/index.js');
    const origStat = await lstat(indexPath);
    await writeFile(indexPath, 'MUTATED!-1234');
    await utimes(indexPath, origStat.atime, origStat.mtime);
    // 2. Delete existing file and entire directory.
    await rm(path.join(ws0, 'pkg/delete-me.txt'));
    await rm(path.join(ws0, 'sibling'), { recursive: true });
    // 3. Replace regular file with a directory containing files.
    await rm(path.join(ws0, 'pkg/replace-with-dir.txt'));
    await mkdir(path.join(ws0, 'pkg/replace-with-dir.txt'));
    await writeFile(path.join(ws0, 'pkg/replace-with-dir.txt/junk.txt'), 'junk');
    // 4. Add top-level and nested extra files + a locked 0o000 directory.
    await writeFile(path.join(ws0, 'top-level-junk.txt'), 'top junk');
    await mkdir(path.join(ws0, 'pkg/locked'));
    await writeFile(path.join(ws0, 'pkg/locked/secret'), 'locked');
    await chmod(path.join(ws0, 'pkg/locked'), 0o000);
    // 5. Mutate external symlink target.
    await writeFile(path.join(ws0, 'pkg/external-link/resource.txt'), 'mutated external');
    // 6. Corrupt internal symlink by replacing it with a regular file.
    await rm(path.join(ws0, 'pkg/internal-link'));
    await writeFile(path.join(ws0, 'pkg/internal-link'), 'not a symlink anymore');

    await recycler.release(state0, { keep: true });
    // Parked workspace must not use a workspace-\d+ name while idle.
    assert.equal((await readdir(scratch)).filter(name => /^workspace-\d+$/.test(name)).length, 0);

    // Acquire for next package (workspace-1 / external-1) and verify complete bit-for-bit reset!
    const ws1 = path.join(scratch, 'workspace-1');
    const ext1 = path.join(scratch, 'external-1');
    const state1 = await recycler.acquire({ context: 'ctx', captured, destination: ws1, externalRoot: ext1, filter: () => true });

    assert.equal(await readFile(path.join(ws1, 'pkg/index.js'), 'utf8'), 'original-1234');
    assert.equal(await readFile(path.join(ws1, 'pkg/delete-me.txt'), 'utf8'), 'keep me');
    assert.equal(await readFile(path.join(ws1, 'pkg/replace-with-dir.txt'), 'utf8'), 'file content');
    assert.equal(await readFile(path.join(ws1, 'sibling/nested/data.txt'), 'utf8'), 'nested data');
    assert.equal(await readFile(path.join(ws1, 'pkg/external-link/resource.txt'), 'utf8'), 'external original');
    assert.equal((await lstat(path.join(ws1, 'pkg/internal-link'))).isSymbolicLink(), true);
    assert.equal(await readlink(path.join(ws1, 'pkg/internal-link')), path.join(ws1, 'sibling/nested/data.txt'));
    assert.ok((await readlink(path.join(ws1, 'pkg/external-link'))).startsWith(ext1));
    await assert.rejects(lstat(path.join(ws1, 'top-level-junk.txt')), { code: 'ENOENT' });
    await assert.rejects(lstat(path.join(ws1, 'pkg/locked')), { code: 'ENOENT' });
    assert.match(await readFile(path.join(ws1, '.git/config'), 'utf8'), new RegExp(ws1.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.equal(await readFile(path.join(outside, 'resource.txt'), 'utf8'), 'external original');

    await recycler.release(state1, { keep: false });
    await assert.rejects(lstat(ws1), { code: 'ENOENT' });
    await assert.rejects(lstat(ext1), { code: 'ENOENT' });
  } finally {
    await recycler.close();
    await removeOwnedTree(temporary);
  }
});

await test('WorkspaceRecycler falls back cleanly if a parked workspace is externally damaged', async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), 'release-recycler-fallback-'));
  const source = path.join(temporary, 'source');
  const scratch = path.join(temporary, 'scratch');
  const captured = path.join(scratch, 'context-0');
  const recycler = new WorkspaceRecycler(scratch);
  try {
    await mkdir(path.join(source, 'pkg'), { recursive: true });
    await writeFile(path.join(source, 'pkg/index.js'), 'clean');
    await mkdir(scratch, { recursive: true });
    await snapshot(source, captured, { filter: () => true, externalRoot: path.join(scratch, 'context-external-0') });

    const ws0 = path.join(scratch, 'workspace-0');
    const state0 = await recycler.acquire({ context: 'ctx', captured, destination: ws0, externalRoot: path.join(scratch, 'external-0'), filter: () => true });
    await recycler.release(state0, { keep: true });

    // Remove the parked workspace behind the recycler's back; acquire must recover via fresh snapshot.
    for (const entry of await readdir(scratch)) {
      if (entry.startsWith('reusable-')) await removeOwnedTree(path.join(scratch, entry));
    }
    const ws1 = path.join(scratch, 'workspace-1');
    const state1 = await recycler.acquire({ context: 'ctx', captured, destination: ws1, externalRoot: path.join(scratch, 'external-1'), filter: () => true });
    assert.equal(await readFile(path.join(ws1, 'pkg/index.js'), 'utf8'), 'clean');
    await recycler.release(state1, { keep: false });
  } finally {
    await recycler.close();
    await removeOwnedTree(temporary);
  }
});

await test('WorkspaceRecycler parallel worker-thread scanner resets multi-subtree mutations and shuts down cleanly', async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), 'release-recycler-workers-'));
  const source = path.join(temporary, 'source');
  const scratch = path.join(temporary, 'scratch');
  const captured = path.join(scratch, 'context-0');
  // Force worker-thread pool path with threshold=1.
  const recycler = new WorkspaceRecycler(scratch, { workerThreshold: 1 });
  try {
    for (const dir of ['alpha', 'beta', 'gamma', 'delta', 'epsilon']) {
      await mkdir(path.join(source, dir), { recursive: true });
      await writeFile(path.join(source, dir, 'file.txt'), `${dir}-original`);
    }
    await mkdir(scratch, { recursive: true });
    await snapshot(source, captured, { filter: () => true, externalRoot: path.join(scratch, 'context-external-0') });

    const ws0 = path.join(scratch, 'workspace-0');
    const state0 = await recycler.acquire({ context: 'ctx', captured, destination: ws0, externalRoot: path.join(scratch, 'external-0'), filter: () => true });
    assert.equal(state0.wsTree.useWorkers, true);
    await writeFile(path.join(ws0, 'alpha/file.txt'), 'mutated');
    await rm(path.join(ws0, 'beta/file.txt'));
    await writeFile(path.join(ws0, 'gamma/extra.txt'), 'extra');
    await writeFile(path.join(ws0, 'brand-new-top.txt'), 'extra top');
    await recycler.release(state0, { keep: true });

    const ws1 = path.join(scratch, 'workspace-1');
    const state1 = await recycler.acquire({ context: 'ctx', captured, destination: ws1, externalRoot: path.join(scratch, 'external-1'), filter: () => true });
    assert.equal(await readFile(path.join(ws1, 'alpha/file.txt'), 'utf8'), 'alpha-original');
    assert.equal(await readFile(path.join(ws1, 'beta/file.txt'), 'utf8'), 'beta-original');
    await assert.rejects(lstat(path.join(ws1, 'gamma/extra.txt')), { code: 'ENOENT' });
    await assert.rejects(lstat(path.join(ws1, 'brand-new-top.txt')), { code: 'ENOENT' });
    await recycler.release(state1, { keep: false });
  } finally {
    await recycler.close();
    await removeOwnedTree(temporary);
  }
});
