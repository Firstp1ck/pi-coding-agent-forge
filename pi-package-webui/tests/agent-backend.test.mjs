import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { agentBackend, backendFromArgs, backendAgentDir, backendSessionDir, ompLaunchArgs, adaptOmpCommand, adaptOmpEvent } from "../lib/agent-backend.mjs";
import { deniedSkillRead, filterOmpToolPayload, filterOmpSkillPrompt, loadedOmpSkills } from "../lib/omp-resources.mjs";
import { createRpcTransportTypes } from "../lib/server/rpc-transports.mjs";

assert.equal(agentBackend(), "pi");
assert.equal(backendFromArgs(["--", "--agent", "omp"]), "pi");
assert.equal(backendFromArgs(["--name", "--agent", "--cwd", "/project"]), "pi");
assert.equal(backendFromArgs(["--agent", "pi", "--agent", "omp"]), "omp");
assert.throws(() => backendFromArgs(["--agent"]), /pi or omp/);
assert.throws(() => agentBackend("auto"), /pi or omp/);
assert.equal(backendAgentDir("pi", {}, "/fixture"), "/fixture/.pi/agent");
assert.equal(backendAgentDir("omp", {}, "/fixture"), "/fixture/.omp/agent");
assert.equal(backendAgentDir("omp", { PI_CODING_AGENT_DIR: "/isolated" }, "/fixture"), "/isolated");
if (process.platform === "linux") {
  const home = await mkdtemp(path.join(tmpdir(), "webui-xdg-"));
  try {
    const env = { XDG_DATA_HOME: path.join(home, "data") };
    const agent = backendAgentDir("omp", env, home);
    const dataRoot = path.join(env.XDG_DATA_HOME, "omp");
    assert.equal(backendSessionDir("omp", agent, env, home), path.join(agent, "sessions"));
    await mkdir(dataRoot, { recursive: true });
    assert.equal(backendSessionDir("omp", agent, env, home), path.join(dataRoot, "sessions"));
    const customAgent = path.join(home, "custom");
    assert.equal(backendSessionDir("omp", customAgent, env, home), path.join(customAgent, "sessions"));
    assert.equal(backendSessionDir("pi", agent, env, home), path.join(agent, "sessions"));
    const profileAgent = path.join(home, ".omp", "profiles", "work", "agent");
    const profileData = path.join(dataRoot, "profiles", "work");
    const profileEnv = { ...env, OMP_PROFILE: "work", PI_CODING_AGENT_DIR: profileAgent };
    assert.equal(backendSessionDir("omp", profileAgent, profileEnv, home), path.join(profileAgent, "sessions"));
    await mkdir(profileData, { recursive: true });
    assert.equal(backendSessionDir("omp", profileAgent, profileEnv, home), path.join(profileData, "sessions"));
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}
const args = ompLaunchArgs({ packageRoot: "/package", noSession: true, args: ["--model", "fixture/model"] });
assert.ok(args.includes("--no-session"));
assert.ok(!args.includes("--no-extensions"), "native linked resource discovery must stay enabled");
assert.deepEqual(adaptOmpCommand({ id: "1", type: "get_commands" }), { id: "1", type: "get_available_commands" });
assert.deepEqual(adaptOmpEvent({ type: "session_settled" }), { type: "agent_settled" });

const skills = loadedOmpSkills([{ name: "safe", filePath: "/skills/safe/SKILL.md", description: "A & B" }], []);
assert.equal(deniedSkillRead("skill://safe/reference.md", "/", skills, () => false), "safe");
assert.equal(deniedSkillRead("/skills/safe/SKILL.md", "/", skills, () => false), "safe");
assert.equal(deniedSkillRead("/skills/safety/file", "/", skills, () => false), undefined);
assert.equal(deniedSkillRead("skill://unknown/SKILL.md", "/", skills, () => true), "unknown/SKILL.md");
assert.equal(filterOmpSkillPrompt("before<skills>old</skills>after", []), "beforeafter");
assert.equal(filterOmpSkillPrompt("unrelated prompt block", skills), "unrelated prompt block");
const history = [{ role: "assistant", tool_calls: [{ function: { name: "write" } }] }];
for (const tools of [[{ name: "read" }, { name: "write" }], [{ function: { name: "read" } }, { function: { name: "write" } }], [{ functionDeclarations: [{ name: "read" }, { name: "write" }] }]]) {
  const result = filterOmpToolPayload({ request: { config: { tools }, messages: history } }, (name) => name === "read");
  assert.equal(JSON.stringify(result.request.config.tools).includes("write"), false);
  assert.strictEqual(result.request.messages, history, "tool history is never a declaration catalog");
}

const { SupervisorPiRpcProcess } = createRpcTransportTypes({
  assertNativeRpcAdmission: async () => {}, sanitizeError: String, requestTimeoutMs: 1000, supervisorCommandTimeoutMaxMs: 5000,
  adaptCommand: adaptOmpCommand, adaptEvent: adaptOmpEvent,
});
const sent = [];
const rpc = new SupervisorPiRpcProcess({ tabId: "fixture", supervisor: {
  command: async (_tab, command) => { sent.push(command); return { type: "response", command: command.type, success: true, data: { queuedMessageCount: 3 } }; },
  write: async (_tab, command) => { sent.push(command); },
} });
await rpc.send({ type: "get_commands" });
assert.equal(sent[0].type, "get_available_commands");
const state = await rpc.send({ type: "get_state" });
assert.equal(state.data.pendingMessageCount, 3);
const events = [];
rpc.onEvent((event) => events.push(event));
rpc.receiveSupervisorEvent({ payload: { type: "session_settled" } });
assert.equal(events[0].type, "agent_settled");
console.log("agent backend boundary tests passed");
