#!/usr/bin/env node
// Runs a skill's pipeline of agents (/new-questions' batch.js, /fix-questions' fix.js, blind.js, sample.js) from any
// coding agent: each agent is a process of its own, `claude -p` or `codex exec`, on the model its role has in
// lineup.mjs, whichever agent started the run. Claude Code and Codex run it the same way. The lineup is `claude`
// (Claude only) unless ALMANAC_LINEUP names another (`mixed`: the blind answerer on an OpenAI model, in Codex).
//
//   node run.mjs <script.js> --args <args.json> --run <dir> [--parallel 12] [--hours 4] [--detach]
//       runs the script's stages; run again with the same --run to resume: an agent whose result is kept (the same
//       role, model, prompt and schema) isn't started again. --detach starts it in the background and returns.
//   node run.mjs wait <dir> [--minutes 9]
//       waits for a run started with --detach, at most that long, and says where it is. Exit 0: finished and done;
//       2: finished, not done (resume it); 3: still running (wait again); 1: stopped (read why).
//   node run.mjs status <dir>
//       says where a run is, without waiting.
//   node run.mjs check
//       asks every model of the lineup a one-line question: is each there, and is it the one that answers?
//
// The run folder keeps everything: args.json, status.json, run.log, result.json, and per agent agents/<label>/ (its
// prompt, schema, transcript, result). A script is an ES module: `export const meta = {name, description, roles,
// phases}` and `export default async function ({args, agent, parallel, pipeline, phase, log, sh})`, where
// `agent(prompt, {role, label, phase, schema})` resolves to the agent's structured answer, or null when it failed.
//
// No run goes on with a weaker model: every role's model is asked first, and an agent that ran on another model, or
// whose model is not there, stops the whole run (exit 1). Tell the owner; never change lineup.mjs to get past it.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { LINEUP, LINEUP_NAME } from "./lineup.mjs";

const SELF = fileURLToPath(import.meta.url);
// The Claude agents' permission mode: auto lets an agent run its scripts and read pages without asking anyone, and
// still refuses what is plainly dangerous. A run has no one to answer a prompt.
const CLAUDE_PERMISSIONS = process.env.ALMANAC_CLAUDE_PERMISSIONS || "auto";

const [cmd, ...rest] = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : fallback;
};
const flag = (name) => rest.includes(`--${name}`);
const die = (msg) => {
  console.error(`run.mjs: ${msg}`);
  process.exit(1);
};
const now = () => new Date().toISOString();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJSON = (f) => {
  try {
    return JSON.parse(fs.readFileSync(f, "utf8"));
  } catch {
    return null;
  }
};
const writeJSON = (f, v) => {
  fs.writeFileSync(`${f}.tmp`, `${JSON.stringify(v, null, 2)}\n`);
  fs.renameSync(`${f}.tmp`, f);
};
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
};
const safe = (label) => label.replace(/[^\p{L}\p{N}._-]+/gu, "-");

// ---- a run ----

// Agents started inside Codex's sandbox could reach neither their models nor the web.
function unsandboxed() {
  if (process.env.CODEX_SANDBOX) {
    die("Codex's sandbox is on for this command, so its agents could reach neither their models nor the web. Run it outside the sandbox: approve it to run with full access.");
  }
}

async function main(script) {
  unsandboxed();
  const dir = path.resolve(opt("run") ?? die("--run <dir> is needed"));
  const argsFile = opt("args") ?? die("--args <args.json> is needed");
  const args = readJSON(argsFile) ?? die(`can't read ${argsFile} as JSON`);
  fs.mkdirSync(dir, { recursive: true });
  const pidFile = path.join(dir, "pid");
  const other = Number(readJSON(pidFile));
  if (other && other !== process.pid && alive(other)) die(`a runner (pid ${other}) is already at ${dir}`);

  if (flag("detach")) {
    const out = fs.openSync(path.join(dir, "stdout.log"), "a");
    const argv = process.argv.slice(2).filter((a) => a !== "--detach");
    const child = spawn(process.execPath, [SELF, ...argv], { detached: true, stdio: ["ignore", out, out] });
    child.unref();
    writeJSON(pidFile, child.pid);
    console.log(`started (pid ${child.pid}): node ${SELF} wait ${dir}`);
    return;
  }

  writeJSON(pidFile, process.pid);
  writeJSON(path.join(dir, "args.json"), args);
  fs.rmSync(path.join(dir, "result.json"), { force: true });
  const mod = await import(pathToFileURL(path.resolve(script)).href);
  const meta = mod.meta ?? die(`${script} exports no meta`);
  const roles = meta.roles ?? die(`${script}'s meta names no roles`);
  for (const r of roles) if (!LINEUP[r]) die(`${script} asks for the role "${r}", which lineup.mjs doesn't have`);

  const run = new Run(dir, args, meta, Number(opt("parallel", 12)), Number(opt("hours", 4)));
  for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sig, () => run.abort(`stopped by ${sig}`));
  run.log(`${meta.name}, lineup ${LINEUP_NAME}: ${roles.map((r) => `${r} ${LINEUP[r].name}`).join(", ")}`);

  let result;
  const bad = await run.preflight(roles);
  if (bad) run.abort(bad);
  else {
    try {
      result = await mod.default({
        args,
        agent: run.agent.bind(run),
        parallel: run.parallel.bind(run),
        pipeline: run.pipeline.bind(run),
        phase: run.phase.bind(run),
        log: run.log.bind(run),
        sh: run.sh.bind(run),
      });
    } catch (e) {
      run.log(`the script failed: ${e.stack ?? e}`);
      result = { done: false, error: String(e.message ?? e) };
    }
  }
  result = { ...(result ?? { done: false }), ...(run.aborted ? { done: false, stopped: run.aborted } : {}) };
  writeJSON(path.join(dir, "result.json"), result);
  run.finish(result);
  console.log(JSON.stringify(result));
  process.exit(run.aborted ? 1 : result.done ? 0 : 2);
}

class Run {
  constructor(dir, args, meta, parallel, hours) {
    Object.assign(this, { dir, args, meta, limit: Math.max(1, parallel), timeout: hours * 3600e3 });
    this.running = 0;
    this.queue = [];
    this.children = new Set();
    this.aborted = null;
    this.status = { name: meta.name, pid: process.pid, started: now(), phase: null, finished: null, agents: {} };
    this.save();
  }

  save() {
    writeJSON(path.join(this.dir, "status.json"), this.status);
  }

  log(msg) {
    const line = `${now().slice(11, 19)} ${msg}`;
    console.log(line);
    fs.appendFileSync(path.join(this.dir, "run.log"), `${line}\n`);
  }

  phase(title) {
    this.status.phase = title;
    this.save();
    this.log(`— ${title}`);
  }

  finish(result) {
    this.status.finished = now();
    this.status.done = Boolean(result.done);
    if (this.aborted) this.status.stopped = this.aborted;
    this.save();
  }

  abort(why) {
    if (this.aborted) return;
    this.aborted = why;
    this.log(`STOPPED: ${why}`);
    for (const c of this.children) killTree(c);
  }

  async slot() {
    if (this.running < this.limit) {
      this.running++;
      return;
    }
    await new Promise((r) => this.queue.push(r));
  }

  release() {
    const next = this.queue.shift();
    if (next) next();
    else this.running--;
  }

  // Each item through every stage in turn, items side by side: an item's next stage starts as soon as its last one
  // is done. A stage that throws or gives nothing ends that item with null.
  async pipeline(items, ...stages) {
    return Promise.all(
      items.map(async (item, i) => {
        let value = item;
        for (const stage of stages) {
          try {
            value = await stage(value, item, i);
          } catch (e) {
            this.log(`${JSON.stringify(item)}: ${e.message ?? e}`);
            return null;
          }
          if (value == null) return null;
        }
        return value;
      }),
    );
  }

  async parallel(fns) {
    return Promise.all(
      fns.map(async (fn) => {
        try {
          return await fn();
        } catch (e) {
          this.log(`failed: ${e.message ?? e}`);
          return null;
        }
      }),
    );
  }

  // A command the script runs itself (no agent), its output kept like an agent's result.
  async sh(file, argv, { label }) {
    const where = path.join(this.dir, "steps");
    fs.mkdirSync(where, { recursive: true });
    const keep = path.join(where, `${safe(label)}.json`);
    const hash = digest([file, ...argv]);
    const kept = readJSON(keep);
    if (kept?.hash === hash) {
      this.log(`${label}: kept`);
      return kept.stdout;
    }
    const { code, stdout, stderr } = await exec(file, argv, { cwd: this.args.repo ?? process.cwd() });
    if (code !== 0) throw new Error(`${label}: ${file} exited ${code}: ${tail(stderr)}`);
    writeJSON(keep, { hash, stdout });
    this.log(`${label}: ${stdout.trim().split("\n").at(-1)}`);
    return stdout;
  }

  async agent(prompt, { role, label, phase, schema }) {
    const spec = LINEUP[role];
    if (!spec || !this.meta.roles.includes(role)) throw new Error(`${label}: the role "${role}" isn't in the script's meta.roles`);
    if (this.aborted) return null;
    const where = path.join(this.dir, "agents", safe(label));
    const hash = digest([spec.cli, spec.model, spec.effort, spec.web, prompt, schema]);
    const kept = readJSON(path.join(where, "result.json"));
    if (kept?.hash === hash) {
      this.track(label, { role, model: spec.model, phase, state: "kept" });
      return kept.output;
    }
    fs.rmSync(where, { recursive: true, force: true });
    fs.mkdirSync(where, { recursive: true });
    fs.writeFileSync(path.join(where, "prompt.md"), prompt);
    await this.slot();
    try {
      for (let attempt = 1; ; attempt++) {
        if (this.aborted) return null;
        this.track(label, { role, model: spec.model, phase, state: "running", attempt, started: now() });
        try {
          const output = await this.once(spec, prompt, schema, where, this.timeout);
          writeJSON(path.join(where, "result.json"), { hash, role, model: spec.model, output });
          this.track(label, { state: "done", ended: now() });
          return output;
        } catch (e) {
          if (e.fatal) this.abort(`${label}: ${e.message}`);
          const again = !e.fatal && !e.final && attempt < 2 && !this.aborted;
          this.track(label, { state: again ? "retrying" : "failed", ended: now(), error: e.message });
          this.log(`${label}: ${e.message}${again ? " — once more" : ""}`);
          if (!again) return null;
        }
      }
    } finally {
      this.release();
    }
  }

  track(label, fields) {
    this.status.agents[label] = { ...this.status.agents[label], ...fields };
    if (fields.state && fields.state !== "running") this.log(`${label}: ${fields.state}`);
    this.save();
  }

  // Every model the script uses answers one line, before the first agent starts.
  async preflight(roles) {
    this.log("checking the models");
    const fails = await Promise.all(
      roles.map(async (role) => {
        const where = path.join(this.dir, "check", role);
        fs.mkdirSync(where, { recursive: true });
        try {
          await this.once({ ...LINEUP[role], effort: "low", web: false }, "Reply with ok = true. Do nothing else.", OK, where, 5 * 60e3, where);
          return null;
        } catch (e) {
          return `${role} (${LINEUP[role].name}): ${e.message}`;
        }
      }),
    ).then((f) => f.filter(Boolean));
    if (!fails.length) return null;
    return `a model of the lineup didn't answer: ${fails.join("; ")}. Tell the owner; never run on another model.`;
  }

  // One attempt of one agent. Throws an Error with .fatal (stop the run: a model missing or replaced) or .final
  // (don't try again: a usage limit).
  async once(spec, prompt, schema, where, timeout, cwd = this.args.repo ?? process.cwd()) {
    const env = { ...process.env, ALMANAC_AGENT_RUN: "1" };
    const out = await (spec.cli === "claude" ? claude : codex)(spec, prompt, schema, where, timeout, cwd, env, this);
    const problems = invalid(schema, out);
    if (problems) throw new Error(`its answer doesn't fit the schema: ${problems}`);
    return out;
  }

  // The folders an agent writes in besides the checkout: the batch's or the pass's, and (Claude only reads it) the bank.
  dirs(cli) {
    const { batch, work, bank } = this.args;
    return [batch, work, ...(cli === "claude" ? [bank] : [])].filter((d) => d && fs.existsSync(d));
  }
}

const OK = { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] };

async function claude(spec, prompt, schema, where, timeout, cwd, env, run) {
  const argv = [
    "-p",
    "--model",
    spec.model,
    "--effort",
    spec.effort,
    "--permission-mode",
    CLAUDE_PERMISSIONS,
    "--output-format",
    "stream-json",
    "--verbose",
    "--json-schema",
    JSON.stringify(schema),
    "--no-session-persistence",
    ...run.dirs("claude").flatMap((d) => ["--add-dir", d]),
    ...(spec.web ? [] : ["--disallowedTools", "WebFetch,WebSearch"]),
  ];
  const transcript = path.join(where, "transcript.jsonl");
  const { code, stdout, stderr } = await exec("claude", argv, { cwd, env, input: prompt, timeout, run, save: transcript });
  fs.writeFileSync(path.join(where, "stderr.log"), stderr);
  const events = stdout.split("\n").flatMap((l) => {
    try {
      return [JSON.parse(l)];
    } catch {
      return [];
    }
  });
  const result = events.findLast((e) => e.type === "result");
  const said = `${result?.result ?? ""} ${(result?.errors ?? []).join(" ")} ${tail(stderr)}`;
  if (!result || result.is_error || code !== 0) throw classify(`claude exited ${code}: ${said.trim() || "no result"}`);
  const used = Object.keys(result.modelUsage ?? {});
  if (!used.some((m) => m === spec.model || m.startsWith(`${spec.model}[`))) {
    throw fatal(`asked for ${spec.model}, answered by ${used.join(", ") || "no model it named"}`);
  }
  if (result.structured_output == null) throw new Error("no structured answer");
  return result.structured_output;
}

async function codex(spec, prompt, schema, where, timeout, cwd, env, run) {
  const schemaFile = path.join(where, "schema.json");
  const last = path.join(where, "answer.json");
  writeJSON(schemaFile, strict(schema));
  fs.rmSync(last, { force: true });
  const argv = [
    ...(spec.web ? ["--search"] : []),
    "exec",
    "--json",
    "--skip-git-repo-check",
    "--ephemeral",
    "-m",
    spec.model,
    "-c",
    `model_reasoning_effort="${spec.effort}"`,
    "-s",
    "workspace-write",
    ...(spec.web ? ["-c", "sandbox_workspace_write.network_access=true"] : []),
    "-C",
    cwd,
    ...run.dirs("codex").flatMap((d) => ["--add-dir", d]),
    "--output-schema",
    schemaFile,
    "-o",
    last,
    "-",
  ];
  for (const k of Object.keys(env)) if (k.startsWith("CODEX_SANDBOX")) delete env[k];
  const transcript = path.join(where, "transcript.jsonl");
  const { code, stdout, stderr } = await exec("codex", argv, { cwd, env, input: prompt, timeout, run, save: transcript });
  fs.writeFileSync(path.join(where, "stderr.log"), stderr);
  const events = stdout.split("\n").flatMap((l) => {
    try {
      return [JSON.parse(l)];
    } catch {
      return [];
    }
  });
  // Codex names no model in its events: it refuses a model it doesn't have (turn.failed), warns of a model it has no
  // metadata for, and says when it reroutes a turn to another model. Each of these stops the run.
  for (const e of events) {
    const text = JSON.stringify(e);
    if (/reroute/i.test(text)) throw fatal(`codex moved the turn to another model: ${text.slice(0, 300)}`);
    if (/fallback metadata|model metadata for .* not found/i.test(text)) throw fatal(`codex doesn't know ${spec.model}`);
  }
  const failed = events.find((e) => e.type === "turn.failed" || e.type === "error");
  if (failed || code !== 0 || !events.some((e) => e.type === "turn.completed")) {
    throw classify(`codex exited ${code}: ${failed?.error?.message ?? failed?.message ?? tail(stderr)}`);
  }
  const answer = readJSON(last);
  if (answer == null) throw new Error("no structured answer");
  return answer;
}

// A message that says a model is missing stops the run; one that says a usage limit isn't tried again.
function classify(message) {
  const lower = message.toLowerCase();
  if (/model/.test(lower) && /(not found|not_found|not supported|not available|unavailable|does not exist|invalid|unknown|no access)/.test(lower)) {
    return fatal(message);
  }
  const e = new Error(message);
  if (/usage limit|limit reached|quota|credit balance|out of credits/.test(lower)) e.final = true;
  return e;
}
function fatal(message) {
  const e = new Error(message);
  e.fatal = true;
  return e;
}

function exec(file, argv, { cwd, env, input, timeout, run, save } = {}) {
  return new Promise((resolve) => {
    const child = spawn(file, argv, { cwd, env, detached: true, stdio: ["pipe", "pipe", "pipe"] });
    run?.children.add(child);
    const sink = save ? fs.createWriteStream(save) : null;
    let stdout = "";
    let stderr = "";
    // Decoded across chunks: a Cyrillic letter is two bytes, and a long answer is cut between them.
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (d) => {
      stdout += d;
      sink?.write(d);
    });
    child.stderr.on("data", (d) => {
      stderr += d;
    });
    const timer = timeout ? setTimeout(() => killTree(child), timeout) : null;
    child.on("error", (e) => {
      stderr += String(e);
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      run?.children.delete(child);
      sink?.end();
      resolve({ code: code ?? (signal ? `${signal}` : 1), stdout, stderr });
    });
    child.stdin.on("error", () => {});
    child.stdin.end(input ?? "");
  });
}

function killTree(child) {
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {
    child.kill("SIGTERM");
  }
}

const tail = (s) => String(s ?? "").trim().split("\n").slice(-3).join(" ").slice(-500);
const digest = (v) => createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 16);

// Codex wants a strict schema: every object closed, every property required.
function strict(s) {
  if (Array.isArray(s)) return s.map(strict);
  if (!s || typeof s !== "object") return s;
  const out = Object.fromEntries(Object.entries(s).map(([k, v]) => [k, k === "properties" ? Object.fromEntries(Object.entries(v).map(([p, ps]) => [p, strict(ps)])) : strict(v)]));
  if (out.type === "object" && out.properties) {
    out.additionalProperties = false;
    out.required = Object.keys(out.properties);
  }
  return out;
}

// Enough of JSON Schema for the scripts' answers: types, required properties, array items.
function invalid(schema, value, at = "answer") {
  const type = schema?.type;
  const is = {
    object: (v) => v && typeof v === "object" && !Array.isArray(v),
    array: Array.isArray,
    integer: Number.isInteger,
    number: (v) => typeof v === "number",
    string: (v) => typeof v === "string",
    boolean: (v) => typeof v === "boolean",
  };
  if (type && is[type] && !is[type](value)) return `${at} is not ${type}`;
  if (type === "object") {
    for (const k of schema.required ?? []) if (!(k in value)) return `${at}.${k} is missing`;
    for (const [k, s] of Object.entries(schema.properties ?? {})) {
      if (k in value) {
        const p = invalid(s, value[k], `${at}.${k}`);
        if (p) return p;
      }
    }
  }
  if (type === "array" && schema.items) {
    for (const [i, v] of value.entries()) {
      const p = invalid(schema.items, v, `${at}[${i}]`);
      if (p) return p;
    }
  }
  return null;
}

// ---- watching a run ----

async function watch(where, minutes) {
  const dir = path.resolve(where ?? die("which run folder?"));
  const until = Date.now() + minutes * 60e3;
  for (;;) {
    const result = readJSON(path.join(dir, "result.json"));
    const status = readJSON(path.join(dir, "status.json"));
    const pid = Number(readJSON(path.join(dir, "pid")));
    const running = !result && pid && alive(pid);
    if (result || !running || Date.now() >= until) {
      summary(dir, status);
      if (result) {
        console.log(JSON.stringify(result));
        process.exit(result.stopped ? 1 : result.done ? 0 : 2);
      }
      if (!running) {
        console.log(`the runner isn't running and left no result: read ${path.join(dir, "stdout.log")}, then start the same command again to resume`);
        process.exit(1);
      }
      console.log("still running");
      process.exit(3);
    }
    await sleep(Math.min(15e3, Math.max(1e3, until - Date.now())));
  }
}

function summary(dir, status) {
  if (!status) return console.log(`no status in ${dir}`);
  const agents = Object.entries(status.agents ?? {});
  const by = {};
  for (const [, a] of agents) by[a.state] = (by[a.state] ?? 0) + 1;
  console.log(`${status.name}: phase ${status.phase ?? "—"}; agents ${Object.entries(by).map(([s, n]) => `${n} ${s}`).join(", ") || "none yet"}`);
  for (const [label, a] of agents) if (a.state === "failed") console.log(`  ${label}: ${a.error}`);
  let log = "";
  try {
    log = fs.readFileSync(path.join(dir, "run.log"), "utf8");
  } catch {}
  for (const line of log.trim().split("\n").slice(-5)) if (line) console.log(`  ${line}`);
}

// ---- checking the lineup ----

async function check() {
  unsandboxed();
  const dir = fs.mkdtempSync(path.join(process.env.TMPDIR ?? "/tmp", "lineup-"));
  const run = new Run(dir, {}, { name: "check", roles: Object.keys(LINEUP) }, 4, 1);
  const bad = await run.preflight(Object.keys(LINEUP));
  fs.rmSync(dir, { recursive: true, force: true });
  if (bad) die(bad);
  console.log(`lineup ${LINEUP_NAME}\n${Object.entries(LINEUP).map(([r, s]) => `${r}: ${s.name} answers`).join("\n")}`);
}

// ---- the command (last: the classes and helpers above are defined by now) ----

if (!cmd || cmd === "--help" || cmd === "-h") {
  console.log(fs.readFileSync(SELF, "utf8").split("\n").slice(1, 26).join("\n").replace(/^\/\/ ?/gm, ""));
  process.exit(0);
}
if (cmd === "wait" || cmd === "status") await watch(rest[0], cmd === "wait" ? Number(opt("minutes", 9)) : 0);
else if (cmd === "check") await check();
else await main(cmd);
