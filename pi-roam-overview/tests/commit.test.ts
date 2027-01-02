import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { access, mkdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { BACKGROUND_CONTEXT as ctx, type SessionId } from "@earendil-works/pi-roam/v1";
import type { ModelId } from "@earendil-works/pi-roam/v1/providers";
import { BROWSER_SKIP, DESKTOP, owner, person } from "@earendil-works/pi-roam/v1/testing";
import { CommitDraft } from "../src/commit-draft.ts";
import { Overview } from "../src/contract.ts";
import { world } from "./world.ts";

const run = promisify(execFile);
const CARD = "[data-overview-float]";
const FORM = `${CARD} form[aria-label="Commit and Push"]`;
const BRANCH = "perf/library-speedups";

function reply(content: string) {
	return [
		{ delta: { role: "assistant", content }, finish_reason: null },
		{ delta: {}, finish_reason: "stop" },
	]
		.map(
			(choice) =>
				`data: ${JSON.stringify({ id: "commit-fixture", object: "chat.completion.chunk", choices: [{ index: 0, ...choice }] })}\n\n`,
		)
		.concat("data: [DONE]\n\n")
		.join("");
}

test(
	"a blank submit generates then commits; a typed message skips the model and a failed push keeps the commit",
	{ skip: BROWSER_SKIP, timeout: 50_000 },
	async () => {
		const requests: { body: string; key: string | undefined }[] = [];
		let failDraft = false;
		let answer = "Use a map for cart items";
		let responseGate: Promise<void> | undefined;
		const endpoint = createServer((req, res) => {
			let body = "";
			req.setEncoding("utf8").on("data", (chunk) => {
				body += chunk;
			});
			req.on("end", async () => {
				requests.push({ body, key: req.headers.authorization });
				await responseGate;
				if (failDraft) res.writeHead(400).end("fixture error: fixture-credential");
				else res.writeHead(200, { "Content-Type": "text/event-stream" }).end(reply(answer));
			});
		});
		await new Promise<void>((resolve) => endpoint.listen(0, "127.0.0.1", resolve));
		try {
			const address = endpoint.address();
			assert.ok(address && typeof address !== "string");
			const w = await world({ viewport: DESKTOP, commitEndpoint: `http://127.0.0.1:${address.port}/v1` });
			try {
				const { browser } = w.page;
				const open = () => w.page.open(`/at/w/${w.session}?from=pi.coding.app`);
				const git = async (...args: string[]) => (await run("git", args, { cwd: w.folder })).stdout.trim();
				const origin = join(w.folder, "../shop.git");
				const remoteHead = () => git("--git-dir", origin, "rev-parse", BRANCH);
				const find = (text: string, where: string) =>
					`[...document.querySelectorAll(${JSON.stringify(`${where} button`)})].find(x => x.textContent.trim() === ${JSON.stringify(text)} && !x.disabled)`;
				const press = async (text: string, where = FORM) => {
					const button = find(text, where);
					await browser.wait(button);
					await browser.evaluate(`${button}.click()`);
				};
				const select = `document.querySelector(${JSON.stringify(`${FORM} select`)})`;
				const textarea = `document.querySelector(${JSON.stringify(`${FORM} textarea`)})`;
				// An unused filter is common (for example, a machine-wide Git LFS config). Long paths used to overflow the scan.
				await git("config", "filter.unused.clean", "cat");
				const tree = join("fixture-tree", "directory-".repeat(14));
				await mkdir(join(w.folder, tree), { recursive: true });
				for (let batch = 0; batch < 12; batch++) {
					await Promise.all(
						Array.from({ length: 100 }, (_, i) => writeFile(join(w.folder, tree, `${batch}-${i}`), "fixture\n")),
					);
				}
				await git("add", "--", "fixture-tree");
				await git("commit", "-m", "Seed long tracked paths");
				await git("push");
				await writeFile(
					join(w.folder, "notes.txt"),
					"untracked fixture contents should never reach the provider\n",
				);
				const before = await git("rev-parse", "HEAD");
				const status = await git("status", "--porcelain");
				const session = w.session as unknown as SessionId;
				const model = { provider: w.standIn, model: "gpt-6-luna" as ModelId };
				const input = {
					at: { machine: w.machine, folder: w.folder },
					model,
					expected: { branch: BRANCH, head: await git("rev-parse", "--short", "HEAD") },
				};
				const { server } = w.page;
				const viewer = await server.client(
					await person(server, { name: "Viewer", in: [w.session], role: "viewer" }, ctx),
					ctx,
				);
				await assert.rejects(
					viewer.root(
						async (call) => (await call.get(Overview, { workspace: session })).draftCommit(input, call),
						ctx,
					),
					/needs Configure/,
				);
				const own = await server.client(await owner(server, ctx), ctx);
				await assert.rejects(
					own.root(
						async (call) =>
							(await call.get(CommitDraft, { session }, { readyTimeout: 2_000 })).generate(
								{ model, changes: "private" },
								call,
							),
						ctx,
					),
				);
				const draft = (expected = input.expected) =>
					own.root(
						async (call) =>
							(await call.get(Overview, { workspace: session })).draftCommit({ ...input, expected }, call),
						ctx,
					);
				await assert.rejects(draft({ ...input.expected, branch: "stale" }), /checkout changed/);
				await git("config", "filter.fixture.clean", "touch filter-ran; cat");
				await writeFile(join(w.folder, ".gitattributes"), "cart.js filter=fixture\n");
				await assert.rejects(draft(), /can't safely read worktree/);
				await assert.rejects(access(join(w.folder, "filter-ran")), { code: "ENOENT" });
				await rm(join(w.folder, ".gitattributes"));
				await git("config", "--unset", "filter.fixture.clean");
				assert.equal(requests.length, 0);
				await open();
				await press("Commit and Push", CARD);
				await browser.wait(`${select}?.options[0]?.textContent.includes("gpt-6-luna")`);
				assert.equal(requests.length, 0, "opening the form never calls the model");
				const form = `document.querySelector(${JSON.stringify(FORM)})`;
				assert.deepEqual(
					await browser.evaluate(`[...${form}.querySelectorAll('button')].map(x => x.textContent.trim())`),
					["Cancel", "Commit and Push"],
				);
				assert.doesNotMatch(await browser.evaluate<string>(`${form}.innerText`), /stages all|tracked diff/);
				failDraft = true;
				await press("Commit and Push");
				await browser.wait(
					'document.body.innerText.includes("The selected model could not draft a commit message")',
				);
				assert.equal(requests.length, 1);
				assert.equal(requests[0]!.key, "Bearer fixture-credential");
				const request = JSON.parse(requests[0]!.body);
				assert.equal(request.model, "gpt-6-luna");
				assert.equal(request.tools, undefined);
				assert.match(requests[0]!.body, /cart\.js.*notes\.txt.*export const cart = new Map\(\)/s);
				assert.doesNotMatch(requests[0]!.body, /untracked fixture contents/);
				assert.equal(await git("status", "--porcelain"), status, "generation failure never stages files");
				assert.equal(await git("rev-parse", "HEAD"), before);
				assert.equal(await remoteHead(), before);
				assert.equal(await browser.evaluate(`${textarea}.value`), "");
				assert.equal(await browser.evaluate('document.body.innerText.includes("fixture-credential")'), false);

				failDraft = false;
				answer = "Echo fixture-credential";
				await assert.rejects(draft(), /commit message unavailable/);
				answer = "Use a map for cart items";

				// Save an explicit choice, reload, and submit with a blank message.
				await browser.evaluate(
					`(() => { const s = ${select}; s.value = [...s.options].find(o => o.value.includes('gpt-5.9-luna')).value; s.dispatchEvent(new Event('change', { bubbles: true })); })()`,
				);
				await open();
				await press("Commit and Push", CARD);
				await browser.wait(`${select}?.value.includes("gpt-5.9-luna")`);
				const gate = Promise.withResolvers<void>();
				responseGate = gate.promise;
				try {
					const submitButton = find("Commit and Push", FORM);
					await browser.wait(submitButton);
					await browser.evaluate(`${submitButton}.focus()`);
					await browser.enter();
					await browser.wait(`${form}?.innerText.includes("Generating message")`);
					assert.equal(await git("status", "--porcelain"), status, "no staging while the provider is pending");
					assert.equal(await git("rev-parse", "HEAD"), before);
					assert.equal(await remoteHead(), before);
					await browser.evaluate(`${form}.requestSubmit()`);
				} finally {
					gate.resolve();
					responseGate = undefined;
				}
				await browser.wait(`!${form}`);
				assert.equal(requests.length, 3, "submitting again while pending never calls the model twice");
				assert.equal(JSON.parse(requests[2]!.body).model, "gpt-5.9-luna");
				const saved = await git("rev-parse", "HEAD");
				assert.equal(await git("log", "-1", "--format=%s"), "Use a map for cart items");
				assert.equal(await remoteHead(), saved);

				await mkdir(join(origin, "hooks"), { recursive: true });
				await writeFile(join(origin, "hooks/pre-receive"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
				await writeFile(join(w.folder, "cart.js"), "export const cart = new Set();\n");
				answer = "Keep the commit on push failure";
				const size = (height: number) =>
					browser.call("Emulation.setDeviceMetricsOverride", {
						width: DESKTOP.width,
						height,
						deviceScaleFactor: 1,
						mobile: false,
					});
				// Low enough that the card scrolls.
				await size(500);
				await open();
				await press("Commit and Push", CARD);
				await press("Commit and Push");
				await browser.wait('document.body.innerText.includes("Commit saved locally, but the push failed")');
				assert.equal(await git("log", "-1", "--format=%s"), answer);
				// Only the push is left to do, and the card says so where it is scrolled to.
				await browser.wait(`!${form} && !!(${find("Push 1", CARD)})`);
				assert.doesNotMatch(await browser.evaluate<string>("document.body.innerText"), /The checkout changed/);
				const said = await browser.evaluate<{ scrolls: boolean; seen: boolean }>(`(() => {
					const card = document.querySelector(${JSON.stringify(CARD)});
					card.scrollTop = 0;
					const text = [...card.querySelectorAll("*")].findLast((each) => each.textContent.includes("the push failed"));
					const box = text.getBoundingClientRect();
					const around = card.getBoundingClientRect();
					return { scrolls: card.scrollHeight > card.clientHeight, seen: box.top >= around.top && box.bottom <= around.bottom };
				})()`);
				assert.deepEqual(said, { scrolls: true, seen: true });
				assert.equal(requests.length, 4);
				assert.equal(await remoteHead(), saved);
				assert.equal(await git("status", "--porcelain"), "");
				await rm(join(origin, "hooks/pre-receive"));
				await press("Push 1", CARD);
				await browser.wait(`!document.body.innerText.includes("the push failed") && !(${find("Push 1", CARD)})`);
				assert.equal(await remoteHead(), await git("rev-parse", "HEAD"));
				await size(DESKTOP.height);

				// For an unpublished branch, honor Git's pushRemote instead of guessing origin.
				const fork = join(w.folder, "../fork.git");
				await git("init", "--bare", fork);
				await git("remote", "add", "fork", fork);
				await git("switch", "-c", "private-work");
				await git("config", "branch.private-work.pushRemote", "fork");
				await writeFile(join(w.folder, "cart.js"), "export const cart = [];\n");
				await open();
				await press("Commit and Push", CARD);
				await browser.type(`${FORM} textarea`, "Publish to the configured fork");
				failDraft = true;
				await press("Commit and Push");
				await browser.wait(`!document.querySelector(${JSON.stringify(FORM)})`);
				assert.equal(requests.length, 4, "a typed message never calls the model");
				assert.equal(await git("--git-dir", fork, "rev-parse", "private-work"), await git("rev-parse", "HEAD"));
				assert.equal(await git("--git-dir", origin, "branch", "--list", "private-work"), "");

				// A custom refspec that only sends another branch is not a confirmed push of this commit.
				await git("config", "remote.fork.push", "refs/heads/main:refs/heads/main");
				await writeFile(join(w.folder, "cart.js"), "export const cart = new Map();\n");
				await open();
				await press("Commit and Push", CARD);
				await browser.type(`${FORM} textarea`, "Commit with a different push refspec");
				await press("Commit and Push");
				await browser.wait(
					'document.body.innerText.includes("Overview could not confirm it included this commit")',
				);
				await browser.wait(`!${form}`);
				assert.notEqual(await git("--git-dir", fork, "rev-parse", "private-work"), await git("rev-parse", "HEAD"));

				// A hook rejecting the commit leaves the index intact for the user to inspect.
				const head = await git("rev-parse", "HEAD");
				await writeFile(join(w.folder, ".git/hooks/pre-commit"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
				await writeFile(join(w.folder, "cart.js"), "export const cart = {};\n");
				await assert.rejects(
					own.root(
						async (call) =>
							(await call.get(Overview, { workspace: session })).commit(
								{ at: input.at, message: "Rejected", push: false },
								call,
							),
						ctx,
					),
					/staged changes but commit failed/,
				);
				assert.equal(await git("rev-parse", "HEAD"), head);
				assert.equal(await git("diff", "--cached", "--name-only"), "cart.js");
			} finally {
				await rm(join(w.folder, "../shop.git/hooks/pre-receive"), { force: true });
				await w.page.close(ctx);
			}
		} finally {
			endpoint.closeAllConnections();
			await new Promise<void>((resolve) => endpoint.close(() => resolve()));
		}
	},
);
