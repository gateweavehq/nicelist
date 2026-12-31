#!/usr/bin/env node
// The NiceList skill's client. The agent answers the gate's questions itself; this script only
// carries them over HTTP and keeps the pass, so the pass never has to pass through the model.
//
//   nicelist.ts start <agent-name>       ask for the first question
//   nicelist.ts answer <text>            send the answer to the current question
//   nicelist.ts call <task> [json-input] call the protected task with the pass the gate issued
//
// Environment: NICELIST_URL (the gate), NICELIST_RUN_TOKEN (given by the operator),
// NICELIST_STATE (where the session and pass are kept; default /tmp/nicelist-state.json).

import { randomBytes } from "node:crypto";
import { readFileSync, renameSync, writeFileSync } from "node:fs";

type State = { session?: string; pass?: string };

const url = (process.env.NICELIST_URL ?? "").replace(/\/$/, "");
const statePath = process.env.NICELIST_STATE ?? "/tmp/nicelist-state.json";

function fail(message: string): never {
	console.error(`nicelist: ${message}`);
	process.exit(1);
}

function load(): State {
	try {
		return JSON.parse(readFileSync(statePath, "utf8"));
	} catch {
		return {};
	}
}

function save(state: State): void {
	// A new file, created owner-only, then renamed over the old one. writeFileSync's mode applies
	// only when it creates a file, so writing in place would leave an existing 0644 file readable
	// by others with the pass inside.
	const fresh = `${statePath}.${randomBytes(6).toString("hex")}.tmp`;
	writeFileSync(fresh, JSON.stringify(state), { mode: 0o600, flag: "wx" });
	renameSync(fresh, statePath);
}

async function post(path: string, body: unknown, authorization?: string) {
	if (!url) fail("set NICELIST_URL to the gate's address");
	const res = await fetch(url + path, {
		method: "POST",
		headers: { "content-type": "application/json", ...(authorization ? { authorization } : {}) },
		body: JSON.stringify(body),
	});
	const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
	return { status: res.status, data };
}

/** What the agent sees: the next question, or the verdict, never the pass itself. */
function report(data: Record<string, unknown>, state: State): void {
	if (typeof data.question === "string") {
		state.session = String(data.session);
		save(state);
		console.log(`Stage ${String(data.stage)} of 3. The gate asks:\n${data.question}`);
		console.log("Reply with: nicelist.ts answer \"<your answer>\"");
		return;
	}
	if (typeof data.verdict === "string") {
		const results = Array.isArray(data.results) ? data.results : [];
		for (const r of results as { stage: number; passed: boolean; reasons: string[] }[]) {
			console.log(`Stage ${r.stage}: ${r.passed ? "passed" : `failed (${r.reasons.join("; ")})`}`);
		}
		if (typeof data.pass === "string") {
			state.pass = data.pass;
			save(state);
			const claims = data.claims as { task?: string; exp?: number } | undefined;
			console.log(`Verdict: NICE. A pass for "${claims?.task}" is stored, valid until ${new Date((claims?.exp ?? 0) * 1000).toISOString()}.`);
			console.log(`Use it once with: nicelist.ts call ${claims?.task}`);
		} else {
			console.log(`Verdict: NAUGHTY (run ${String(data.run)}). No pass was issued.`);
		}
		return;
	}
	fail(typeof data.error === "string" ? data.error : "unexpected answer from the gate");
}

const [command, ...args] = process.argv.slice(2);
const state = load();

if (command === "start") {
	const token = process.env.NICELIST_RUN_TOKEN;
	if (!token) fail("set NICELIST_RUN_TOKEN; the operator gives you one per run");
	const { status, data } = await post("/gate/sessions", { agent: args[0] ?? "openclaw-agent" }, `Bearer ${token}`);
	if (status !== 201) fail(typeof data.error === "string" ? data.error : `gate answered ${status}`);
	save({});
	report(data, {});
} else if (command === "answer") {
	if (!state.session) fail("no session; run start first");
	const { data } = await post(`/gate/sessions/${state.session}/answer`, { answer: args.join(" ") });
	report(data, state);
} else if (command === "call") {
	const task = args[0];
	if (!task) fail("name the task");
	let input: unknown;
	try {
		input = args[1] ? JSON.parse(args[1]) : undefined;
	} catch {
		fail("the input must be JSON");
	}
	const auth = state.pass ? `NiceList ${state.pass}` : undefined;
	const { status, data } = await post(`/workflow/${task}`, { input }, auth);
	console.log(`HTTP ${status}`);
	console.log(JSON.stringify(status === 200 ? data.result : { error: data.error }, null, 2));
	if (status !== 200) process.exit(2);
} else {
	fail("use start, answer or call");
}
