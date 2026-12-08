import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
	createConditionalSystemPrompts,
	DEFAULT_LOCAL_MODEL_PROVIDERS,
	LOCAL_MODEL_PROMPT_FILE,
	localModelProviders,
	SUBAGENT_GOVERNANCE_CONFIGURATION_ERROR,
	SUBAGENT_GOVERNANCE_SKILL_BRIDGE,
	SUBAGENT_GOVERNANCE_SKILL_NAME,
	subagentGovernanceIsAvailable,
} from "../conditional-system-prompts.ts";

function createHarness(dependencies = {}, { activeTools = [], commands = [] } = {}) {
	let beforeAgentStart;
	createConditionalSystemPrompts({ validateSubagentGovernance: () => true, ...dependencies })({
		getActiveTools: () => activeTools,
		getCommands: () => commands,
		on(name, handler) {
			if (name === "before_agent_start") beforeAgentStart = handler;
		},
	});
	assert.equal(typeof beforeAgentStart, "function", "before_agent_start handler is registered");
	return {
		runOmp(systemPrompt = ["BASE"], context) {
			return beforeAgentStart({ systemPrompt }, context);
		},
		run(systemPrompt = "BASE", selectedTools, context) {
			return beforeAgentStart({
				systemPrompt,
				systemPromptOptions: selectedTools === undefined ? undefined : { selectedTools },
			}, context);
		},
	};
}

function withAgentDir(agentDir, run) {
	const previous = process.env.PI_CODING_AGENT_DIR;
	process.env.PI_CODING_AGENT_DIR = agentDir;
	try {
		return run();
	} finally {
		if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
		else process.env.PI_CODING_AGENT_DIR = previous;
	}
}

function withEnv(name, value, run) {
	const previous = process.env[name];
	if (value === undefined) delete process.env[name];
	else process.env[name] = value;
	try {
		return run();
	} finally {
		if (previous === undefined) delete process.env[name];
		else process.env[name] = previous;
	}
}

function modelContext(provider) {
	return { mode: "tui", model: { provider, id: "fixture-model" }, sessionManager: { getBranch: () => [] } };
}

function withPlatform(platform, run) {
	const descriptor = Object.getOwnPropertyDescriptor(process, "platform");
	assert.ok(descriptor, "process.platform descriptor is available");
	Object.defineProperty(process, "platform", { ...descriptor, value: platform });
	try {
		return run();
	} finally {
		Object.defineProperty(process, "platform", descriptor);
	}
}

function createAgentDir() {
	return mkdtempSync(join(tmpdir(), "pi-conditional-system-prompts-test-"));
}

function writePrompt(agentDir, fileName, content) {
	mkdirSync(agentDir, { recursive: true });
	writeFileSync(join(agentDir, fileName), content, "utf8");
}

test("routes the governance skill bridge only when selected tools include subagent and preserves prior prompt content", () => {
	const harness = createHarness();
	assert.deepEqual(harness.run("BASE\n\nEARLIER", ["read", "subagent"]), {
		systemPrompt: `BASE\n\nEARLIER\n\n${SUBAGENT_GOVERNANCE_SKILL_BRIDGE}`,
	});
	assert.equal(harness.run("BASE", ["read", "grep"]), undefined);
	assert.equal(harness.run("BASE", []), undefined);
	assert.match(SUBAGENT_GOVERNANCE_SKILL_BRIDGE, /read to load and follow the enabled `subagent-governance` skill/);
	assert.match(SUBAGENT_GOVERNANCE_SKILL_BRIDGE, /references\/PI-EXECUTION-ADAPTER\.md/);
	assert.match(SUBAGENT_GOVERNANCE_SKILL_BRIDGE, /stop delegation and report the configuration error/);
	assert.match(SUBAGENT_GOVERNANCE_SKILL_BRIDGE, /do not silently weaken governance/);
});

test("uses active Pi tools when prompt options are absent", () => {
	assert.deepEqual(createHarness({}, { activeTools: ["subagent"] }).run("BASE"), {
		systemPrompt: `BASE\n\n${SUBAGENT_GOVERNANCE_SKILL_BRIDGE}`,
	});
	assert.equal(createHarness().run("BASE"), undefined);
	assert.equal(createHarness({}, { activeTools: ["subagent"] }).run("BASE", []), undefined);
});

test("OMP task routing resolves the loaded governance skill and preserves prompt blocks", async () => {
	const agentDir = createAgentDir();
	try {
		const skillPath = join(agentDir, "SKILL.md");
		writeFileSync(skillPath, "# Portable governance\nRequire a task contract before delegation.\n");
		const harness = createHarness({}, {
			activeTools: ["read", "task"],
			commands: [{ name: "skill:subagent-governance", source: "skill", path: skillPath }],
		});
		const blocks = ["STATIC HEAD", "<project-context>\nCWD: /work/a\n</project-context>", "<memories>\nTurn-specific memory\n</memories>"];
		const result = await harness.runOmp(blocks);
		assert.ok(Array.isArray(result.systemPrompt), "OMP retains its block-valued contract");
		assert.deepEqual(result.systemPrompt.slice(0, 3), blocks, "static and volatile blocks stay byte-identical");
		assert.equal(result.systemPrompt.length, 4);
		assert.equal(blocks.length, 3, "the event's original blocks are not mutated");
		const appendix = result.systemPrompt[3];
		assert.match(appendix, /read.*skill:\/\/subagent-governance/);
		assert.match(appendix, /native `task` tool/);
		assert.doesNotMatch(appendix, /pi-subagents|PI-EXECUTION-ADAPTER/);
		assert.match(appendix, /stop delegation and report the configuration error/);
	} finally {
		rmSync(agentDir, { recursive: true, force: true });
	}
});

test("OMP with no task tool adds no governance instructions or file checks", () => {
	assert.equal(createHarness({}, { activeTools: ["read"] }).runOmp(), undefined);
	assert.equal(createHarness({}, { activeTools: [] }).runOmp(), undefined);
});

test("OMP governance follows active TUI skill scopes without applying profiles to other modes", async () => {
	const agentDir = createAgentDir();
	const previous = process.env.PI_WEBUI_SETTINGS_FILE;
	const settings = join(agentDir, "settings.json");
	process.env.PI_WEBUI_SETTINGS_FILE = settings;
	try {
		const skillPath = join(agentDir, "SKILL.md");
		writeFileSync(skillPath, "# Governance\nRequire a task contract.\n");
		const native = { name: "skill:subagent-governance", source: "skill", path: skillPath };
		const selector = { name: "firstpick-skills", source: "extension" };
		let branch = [];
		const context = { mode: "tui", model: { provider: "fixture", id: "model" }, sessionManager: { getBranch: () => branch } };
		const harness = createHarness({}, { activeTools: ["task"], commands: [native, selector] });
		const save = (enabledSkills, modelSelection) => writeFileSync(settings, JSON.stringify({ resourceDefaults: {
			skills: { enabledSkills }, modelProfiles: modelSelection === undefined ? [] : [{
				provider: "fixture", modelId: "model", skills: { enabledSkills: modelSelection },
			}],
		} }));
		const check = async (enabled, ctx = context, target = harness) => {
			const result = await target.runOmp(["BASE"], ctx);
			assert.match(result.systemPrompt[1], enabled ? /^Before launching or replacing/ : /^Configuration error:/);
		};
		save([]);
		await check(false);
		for (const mode of ["rpc", "acp", "print", "json"]) await check(true, { ...context, mode });
		await check(true, context, createHarness({}, { activeTools: ["task"], commands: [native] }));
		await check(true, context, createHarness({}, { activeTools: ["task"], commands: [native, { ...selector, source: "prompt" }] }));
		save(["subagent-governance"]);
		await check(true);
		save(["subagent-governance"], []);
		await check(false);
		save([], ["subagent-governance"]);
		await check(true);
		branch = [{ type: "custom", customType: "webui-skills-config", data: { enabledSkills: [] } }];
		await check(false);
		branch.push({ type: "custom", customType: "webui-skills-config", data: { version: 2, mode: "inherit" } });
		await check(true);
		branch = [{ type: "custom", customType: "webui-skills-config", data: { disabledSkills: ["subagent-governance"] } }];
		await check(false);
		save([]);
		branch = [{ type: "custom", customType: "webui-skills-config", data: { disabledSkills: [] } }];
		await check(true);
		writeFileSync(settings, "invalid JSON");
		await check(false);
		await check(true, { ...context, mode: "rpc" });
	} finally {
		if (previous === undefined) delete process.env.PI_WEBUI_SETTINGS_FILE;
		else process.env.PI_WEBUI_SETTINGS_FILE = previous;
		rmSync(agentDir, { recursive: true, force: true });
	}
});

test("OMP task turns fail closed for missing, unreadable, empty or non-skill governance entries", async () => {
	const agentDir = createAgentDir();
	try {
		const skillPath = join(agentDir, "SKILL.md");
		const skill = { name: "skill:subagent-governance", source: "skill", path: skillPath };
		for (const commands of [[], [skill], [{ ...skill, path: agentDir }], [{ ...skill, source: "prompt" }]]) {
			const result = await createHarness({}, { activeTools: ["task"], commands }).runOmp();
			assert.deepEqual(result.systemPrompt.slice(0, 1), ["BASE"]);
			assert.match(result.systemPrompt[1], /Configuration error:.*subagent-governance/);
			assert.match(result.systemPrompt[1], /Stop delegation until the skill configuration is restored/);
		}
		writeFileSync(skillPath, " \n");
		assert.match((await createHarness({}, { activeTools: ["task"], commands: [skill] }).runOmp()).systemPrompt[1], /Configuration error:/);
	} finally {
		rmSync(agentDir, { recursive: true, force: true });
	}
});

test("injects a model-visible configuration error when governance is unavailable", () => {
	const harness = createHarness({ validateSubagentGovernance: () => false });
	assert.deepEqual(harness.run("BASE", ["subagent"]), {
		systemPrompt: `BASE\n\n${SUBAGENT_GOVERNANCE_CONFIGURATION_ERROR}`,
	});
	assert.match(SUBAGENT_GOVERNANCE_CONFIGURATION_ERROR, /Stop delegation until the skill configuration is restored/);
});

test("governance availability checks prompt discovery and required files", () => {
	const agentDir = createAgentDir();
	try {
		const skillDir = join(agentDir, "skills", SUBAGENT_GOVERNANCE_SKILL_NAME);
		mkdirSync(join(skillDir, "references"), { recursive: true });
		const skillPath = join(skillDir, "SKILL.md");
		writeFileSync(skillPath, "# Governance\n", "utf8");
		const systemPrompt = `<available_skills><skill><name>${SUBAGENT_GOVERNANCE_SKILL_NAME}</name><location>${skillPath}</location></skill></available_skills>`;
		assert.equal(subagentGovernanceIsAvailable(systemPrompt), false);
		writeFileSync(join(skillDir, "references", "PI-EXECUTION-ADAPTER.md"), "# Adapter\n", "utf8");
		assert.equal(subagentGovernanceIsAvailable(systemPrompt), true);
		assert.equal(subagentGovernanceIsAvailable("<available_skills></available_skills>"), false);
	} finally {
		rmSync(agentDir, { recursive: true, force: true });
	}
});

test("routes the Windows prompt first and the governance bridge second", () => {
	const agentDir = createAgentDir();
	try {
		writePrompt(agentDir, "APPEND_WINDOWS.md", "WINDOWS POLICY");
		withAgentDir(agentDir, () => withPlatform("win32", () => {
			const harness = createHarness();
			assert.deepEqual(harness.run("BASE", ["subagent"]), {
				systemPrompt: `BASE\n\nWINDOWS POLICY\n\n${SUBAGENT_GOVERNANCE_SKILL_BRIDGE}`,
			});
		}));
	} finally {
		rmSync(agentDir, { recursive: true, force: true });
	}
});

test("caches the Windows prompt for the lifetime of an extension instance", () => {
	const agentDir = createAgentDir();
	try {
		writePrompt(agentDir, "APPEND_WINDOWS.md", "FIRST WINDOWS POLICY");
		withAgentDir(agentDir, () => withPlatform("win32", () => {
			const harness = createHarness();
			assert.deepEqual(harness.run("BASE", ["read"]), { systemPrompt: "BASE\n\nFIRST WINDOWS POLICY" });
			writePrompt(agentDir, "APPEND_WINDOWS.md", "SECOND WINDOWS POLICY");
			assert.deepEqual(harness.run("BASE", ["read"]), { systemPrompt: "BASE\n\nFIRST WINDOWS POLICY" });
		}));
	} finally {
		rmSync(agentDir, { recursive: true, force: true });
	}
});

test("OMP also appends the configured Windows policy before its missing-governance error", async () => {
	const agentDir = createAgentDir();
	try {
		writePrompt(agentDir, "APPEND_WINDOWS.md", "OMP WINDOWS POLICY");
		const result = await withAgentDir(agentDir, () => withPlatform("win32", () =>
			createHarness({}, { activeTools: ["task"] }).runOmp(["BASE", "SECOND"])));
		assert.deepEqual(result.systemPrompt.slice(0, 2), ["BASE", "SECOND"]);
		assert.match(result.systemPrompt[2], /^OMP WINDOWS POLICY\n\nConfiguration error:/);
	} finally {
		rmSync(agentDir, { recursive: true, force: true });
	}
});

test("missing-file failure applies only to Windows while the subagent bridge needs no file", () => {
	const agentDir = createAgentDir();
	try {
		withAgentDir(agentDir, () => {
			const harness = createHarness();
			assert.deepEqual(harness.run("BASE", ["subagent"]), {
				systemPrompt: `BASE\n\n${SUBAGENT_GOVERNANCE_SKILL_BRIDGE}`,
			});
			assert.throws(
				() => withPlatform("win32", () => harness.run("BASE", ["read"])),
				(error) => error?.code === "ENOENT",
			);
		});
	} finally {
		rmSync(agentDir, { recursive: true, force: true });
	}
});

test("appends local-model guidance for local providers in Pi and OMP after Windows guidance", () => {
	const agentDir = createAgentDir();
	try {
		writePrompt(agentDir, LOCAL_MODEL_PROMPT_FILE, "  LOCAL FUNDAMENTALS\n");
		writePrompt(agentDir, "APPEND_WINDOWS.md", "WINDOWS POLICY");
		withAgentDir(agentDir, () => withEnv("PI_LOCAL_MODEL_PROVIDERS", undefined, () => {
			for (const provider of DEFAULT_LOCAL_MODEL_PROVIDERS) {
				assert.deepEqual(createHarness().run("BASE", ["read"], modelContext(provider)), {
					systemPrompt: "BASE\n\nLOCAL FUNDAMENTALS",
				}, provider);
			}
			assert.deepEqual(createHarness().run("BASE", ["subagent"], modelContext("lmstudio")), {
				systemPrompt: `BASE\n\nLOCAL FUNDAMENTALS\n\n${SUBAGENT_GOVERNANCE_SKILL_BRIDGE}`,
			});
			// Without the task tool the OMP path returns synchronously, so the agent-dir override still applies.
			assert.deepEqual(createHarness({}, { activeTools: ["read"] }).runOmp(["BASE", "SECOND"], modelContext("ollama")), {
				systemPrompt: ["BASE", "SECOND", "LOCAL FUNDAMENTALS"],
			});
			assert.deepEqual(withPlatform("win32", () => createHarness().run("BASE", ["read"], modelContext("lmstudio"))), {
				systemPrompt: "BASE\n\nWINDOWS POLICY\n\nLOCAL FUNDAMENTALS",
			});
		}));
	} finally {
		rmSync(agentDir, { recursive: true, force: true });
	}
});

test("adds no local-model guidance for hosted providers or an unknown model", () => {
	const agentDir = createAgentDir();
	try {
		writePrompt(agentDir, LOCAL_MODEL_PROMPT_FILE, "LOCAL FUNDAMENTALS");
		withAgentDir(agentDir, () => withEnv("PI_LOCAL_MODEL_PROVIDERS", undefined, () => {
			const harness = createHarness();
			for (const provider of ["openai", "openai-codex", "openrouter"]) {
				assert.equal(harness.run("BASE", ["read"], modelContext(provider)), undefined, provider);
			}
			assert.equal(harness.run("BASE", ["read"]), undefined);
			assert.equal(harness.run("BASE", ["read"], { mode: "tui", sessionManager: { getBranch: () => [] } }), undefined);
		}));
	} finally {
		rmSync(agentDir, { recursive: true, force: true });
	}
});

test("PI_LOCAL_MODEL_PROVIDERS replaces the local provider set and an empty value disables it", () => {
	const agentDir = createAgentDir();
	try {
		writePrompt(agentDir, LOCAL_MODEL_PROMPT_FILE, "LOCAL FUNDAMENTALS");
		withAgentDir(agentDir, () => {
			withEnv("PI_LOCAL_MODEL_PROVIDERS", " vllm , openai ,", () => {
				const harness = createHarness();
				assert.deepEqual(harness.run("BASE", ["read"], modelContext("vllm")), { systemPrompt: "BASE\n\nLOCAL FUNDAMENTALS" });
				assert.deepEqual(harness.run("BASE", ["read"], modelContext("openai")), { systemPrompt: "BASE\n\nLOCAL FUNDAMENTALS" });
				assert.equal(harness.run("BASE", ["read"], modelContext("lmstudio")), undefined);
			});
			withEnv("PI_LOCAL_MODEL_PROVIDERS", "", () => {
				assert.equal(createHarness().run("BASE", ["read"], modelContext("lmstudio")), undefined);
			});
		});
	} finally {
		rmSync(agentDir, { recursive: true, force: true });
	}
	assert.deepEqual([...localModelProviders({})], [...DEFAULT_LOCAL_MODEL_PROVIDERS]);
	assert.equal(localModelProviders({ PI_LOCAL_MODEL_PROVIDERS: " , " }).size, 0);
});

test("skips missing or empty local-model guidance without caching the miss", () => {
	const agentDir = createAgentDir();
	try {
		withAgentDir(agentDir, () => withEnv("PI_LOCAL_MODEL_PROVIDERS", undefined, () => {
			const harness = createHarness();
			assert.equal(harness.run("BASE", ["read"], modelContext("lmstudio")), undefined);
			assert.deepEqual(harness.run("BASE", ["subagent"], modelContext("lmstudio")), {
				systemPrompt: `BASE\n\n${SUBAGENT_GOVERNANCE_SKILL_BRIDGE}`,
			});
			writePrompt(agentDir, LOCAL_MODEL_PROMPT_FILE, "LATE FUNDAMENTALS");
			assert.deepEqual(harness.run("BASE", ["read"], modelContext("lmstudio")), { systemPrompt: "BASE\n\nLATE FUNDAMENTALS" });

			writePrompt(agentDir, LOCAL_MODEL_PROMPT_FILE, " \n");
			assert.equal(createHarness().run("BASE", ["read"], modelContext("lmstudio")), undefined);
		}));
	} finally {
		rmSync(agentDir, { recursive: true, force: true });
	}
});
