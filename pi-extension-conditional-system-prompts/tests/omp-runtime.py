"""Capture actual isolated OMP turns and loopback provider request bodies."""
import argparse
import fcntl
import hashlib
import http.server
import json
import os
import pathlib
import pty
import select
import shutil
import signal
import struct
import subprocess
import tempfile
import termios
import threading
import time

parser = argparse.ArgumentParser()
parser.add_argument("--baseline", action="store_true")
parser.add_argument("--output", required=True, type=pathlib.Path)
args = parser.parse_args()
omp_binary = shutil.which("omp")
if omp_binary is None:
    parser.error("omp must be installed and available on PATH")
package = pathlib.Path(__file__).resolve().parents[1]
root = package.parent
out = args.output.resolve()
out.mkdir(parents=True, exist_ok=True)
scratch = pathlib.Path(tempfile.mkdtemp(prefix="omp-conditional-"))
requests = []


class Provider(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        requests.append({"path": self.path, "body": body})
        text = "Loopback fixture received this system-prompt addition:\n"
        systems = [m["content"] for m in body["messages"] if m["role"] in ("system", "developer")]
        system = "\n\n".join(systems)
        addition = system.rsplit("\n\n", 1)[-1]
        text += addition if "Before launching or replacing" in addition or "Configuration error:" in addition else "No conditional delegation guidance."
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        for delta, finish in [({"role": "assistant", "content": text}, None), ({}, "stop")]:
            chunk = {"id": "fixture", "object": "chat.completion.chunk", "created": 1,
                     "model": "fixture", "choices": [{"index": 0, "delta": delta, "finish_reason": finish}]}
            self.wfile.write(("data: " + json.dumps(chunk) + "\n\n").encode())
        self.wfile.write(b"data: [DONE]\n\n")
        self.wfile.flush()


server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Provider)
thread = threading.Thread(target=server.serve_forever, daemon=True)
thread.start()
records = []
all_raw = []
try:
    for scenario, tools, skill in [("valid-governance", "read,task", True),
                                  ("no-delegation", "read", True),
                                  ("missing-governance", "read,task", False)]:
        home = scratch / scenario / "home"
        work = scratch / scenario / "work"
        agent = home / ".omp/agent"
        agent.mkdir(parents=True)
        work.mkdir(parents=True)
        if skill:
            skill_dir = agent / "skills/subagent-governance"
            skill_dir.mkdir(parents=True)
            (skill_dir / "SKILL.md").write_text("---\nname: subagent-governance\ndescription: Fixture governance for isolated compatibility checks.\n---\n# Fixture governance\nRequire an approved task contract and one writer per tree.\n")
        model = {"providers": {"fixture": {"baseUrl": f"http://127.0.0.1:{server.server_port}/v1",
                  "apiKey": "local-fixture-only", "api": "openai-completions",
                  "models": [{"id": "fixture", "name": "Local scripted fixture", "reasoning": False,
                              "compat": {"supportsMultipleSystemMessages": True},
                              "input": ["text"], "cost": {"input": 0, "output": 0, "cacheRead": 0, "cacheWrite": 0},
                              "contextWindow": 128000, "maxTokens": 1024}]}}}
        (agent / "models.yml").write_text(json.dumps(model))
        (agent / "config.yml").write_text("skills:\n  enableSkillCommands: true\n")
        env = {"HOME": str(home), "XDG_CONFIG_HOME": str(home / ".config"),
               "XDG_DATA_HOME": str(home / ".local/share"), "XDG_CACHE_HOME": str(home / ".cache"),
               "PATH": str(pathlib.Path(omp_binary).parent) + os.pathsep + os.defpath, "TERM": "xterm-256color",
               "COLORTERM": "truecolor", "LANG": "C.UTF-8", "TMPDIR": os.environ.get("TMPDIR", tempfile.gettempdir())}
        script = "set -eu\nPS4='$ '\nset -x\nomp --version\nomp plugin link \"$1\"\nomp --offline --no-lsp --no-title --no-context-files --no-rules --no-session --model fixture/fixture --thinking off --tools \"$2\" --max-time 30s -p 'Reply without calling tools.'\n"
        command = ["/bin/bash", "--noprofile", "--norc", "-c", script, "omp-conditional", str(package), tools]
        master, slave = pty.openpty()
        fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 52, 140, 0, 0))
        process = subprocess.Popen(command, cwd=work, env=env, stdin=slave, stdout=slave, stderr=slave, start_new_session=True)
        os.close(slave)
        chunks = []
        start = time.monotonic()
        first_request = len(requests)
        try:
            while True:
                if time.monotonic() - start > 50:
                    raise TimeoutError(f"{scenario} exceeded 50 seconds")
                ready, _, _ = select.select([master], [], [], 0.1)
                if ready:
                    try:
                        data = os.read(master, 65536)
                    except OSError:
                        break
                    if not data:
                        break
                    chunks.append(data)
                elif process.poll() is not None:
                    break
            code = process.wait(timeout=5)
        finally:
            if process.poll() is None:
                os.killpg(process.pid, signal.SIGKILL)
                process.wait(timeout=5)
            os.close(master)
        raw = b"".join(chunks)
        prefix = "baseline-" if args.baseline else ""
        (out / f"{prefix}{scenario}.ansi").write_bytes(raw)
        delivered = requests[first_request:]
        (out / f"{prefix}{scenario}-requests.json").write_text(json.dumps(delivered, indent=2) + "\n")
        all_raw.append(raw)
        record = {"scenario": scenario, "command": command, "cwd": str(work), "isolatedHome": str(home),
                  "exitCode": code, "requests": len(delivered), "elapsedSeconds": round(time.monotonic() - start, 3)}
        records.append(record)
        print(json.dumps(record), flush=True)
        print(raw.decode(errors="replace"), flush=True)
finally:
    server.shutdown()
    server.server_close()

prefix = "baseline-" if args.baseline else ""
(out / f"{prefix}terminal.ansi").write_bytes(b"\r\n\r\n".join(all_raw))
meta = {"package": package.name, "version": json.loads((package / "package.json").read_text())["version"],
        "revision": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=root, text=True).strip(),
        "sourceSha256": hashlib.sha256((package / "conditional-system-prompts.ts").read_bytes()).hexdigest(),
        "ompVersion": "19.2.1", "columns": 140, "rows": 52, "scenarios": records,
        "runnerSha256": hashlib.sha256(pathlib.Path(__file__).read_bytes()).hexdigest(),
        "capture": "Actual PTY bytes from OMP CLI; scripted SSE loopback provider echoes received system appendix.",
        "credentials": "No live credentials. Isolated HOME and env allowlist; fixture key only.", "screenshots": []}
(out / f"{prefix}provenance.json").write_text(json.dumps(meta, indent=2) + "\n")
assert all(record["exitCode"] == 0 and record["requests"] == 1 for record in records)
for scenario, expected in [("valid-governance", "Before launching or replacing"),
                           ("no-delegation", None), ("missing-governance", "Configuration error:")]:
    request = json.loads((out / f"{prefix}{scenario}-requests.json").read_text())[0]["body"]
    system = "\n\n".join(m["content"] for m in request["messages"] if m["role"] in ("system", "developer"))
    names = [t["function"]["name"] for t in request.get("tools", [])]
    assert ("task" in names) == (scenario != "no-delegation"), names
    if expected:
        assert expected in system, f"{scenario}: expected {expected!r} in actual provider system prompt"
        blocks = [m["content"] for m in request["messages"] if m["role"] in ("system", "developer")]
        assert len(blocks) > 1, f"{scenario}: original prompt blocks were collapsed"
        assert blocks[-1].startswith(expected), f"{scenario}: conditional appendix must be a separate trailing block"
    else:
        assert "Before launching or replacing" not in system and "Configuration error:" not in system
print("PASS: all real OMP provider requests contain the expected conditional prompt and active tools.")
