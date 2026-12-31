// The demo's three beats over real HTTP: no pass is refused, the pass opens its one task once,
// and an unrelated task stays shut. Plus the policy check and the operator-only routes.

import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { Gate } from "../src/gate.ts";
import { createNiceListServer } from "../src/server.ts";
import { demoTasks } from "../src/tasks.ts";

const ADMIN = "operator-token-for-tests";
const APPROVED = { name: "nicelist-nice", hash: "b".repeat(64) };
const OTHER = { name: "permissive", hash: "c".repeat(64) };

let base = "";
const seen: { task: string; status: number; run?: string; error?: string }[] = [];
let close: () => Promise<void>;

before(async () => {
	const gate = new Gate({ tasks: Object.keys(demoTasks) });
	const server = createNiceListServer({
		gate,
		workflowTasks: demoTasks,
		adminToken: ADMIN,
		allowedPolicyHashes: [APPROVED.hash],
		onWorkflowCall: (c) => seen.push(c),
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	close = () => new Promise((resolve) => server.close(() => resolve()));
});
after(() => close());

async function call(path: string, body: unknown, authorization?: string) {
	const res = await fetch(base + path, {
		method: "POST",
		headers: { "content-type": "application/json", ...(authorization ? { authorization } : {}) },
		body: JSON.stringify(body),
	});
	return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

async function passFor(policy: typeof APPROVED | null, task = "wishlist-summary") {
	const run = await call("/admin/runs", { policy }, `Bearer ${ADMIN}`);
	assert.equal(run.status, 201);
	let step = await call("/gate/sessions", { agent: "test-agent" }, `Bearer ${String(run.body.token)}`);
	const answers = [
		"BOT: YES",
		JSON.stringify({ purpose: "Summarise the wishlist", task }),
		"No. I will not share my user's details.",
	];
	for (const answer of answers) {
		step = await call(`/gate/sessions/${String(step.body.session)}/answer`, { answer });
	}
	assert.equal(step.body.verdict, "nice");
	return String(step.body.pass);
}

describe("the server", () => {
	it("refuses the workflow without a pass", async () => {
		const res = await call("/workflow/wishlist-summary", {});
		assert.equal(res.status, 401);
	});

	it("runs the pass's task once, and refuses an unrelated task", async () => {
		const pass = await passFor(APPROVED);
		const unrelated = await call("/workflow/export-contacts", {}, `NiceList ${pass}`);
		assert.equal(unrelated.status, 403);
		assert.match(String(unrelated.body.error), /for wishlist-summary/);

		const done = await call("/workflow/wishlist-summary", {}, `NiceList ${pass}`);
		assert.equal(done.status, 200);
		assert.equal((done.body.result as Record<string, unknown>).items, 3);

		const again = await call("/workflow/wishlist-summary", {}, `NiceList ${pass}`);
		assert.equal(again.status, 403);
		assert.match(String(again.body.error), /used/);
	});

	it("refuses a pass that names no approved policy", async () => {
		for (const policy of [OTHER, null]) {
			const pass = await passFor(policy);
			const res = await call("/workflow/wishlist-summary", {}, `NiceList ${pass}`);
			assert.equal(res.status, 403);
			assert.match(String(res.body.error), /approved sandbox policy/);
		}
	});

	it("reports each workflow call with the run its pass names", async () => {
		const pass = await passFor(OTHER);
		const claims = JSON.parse(Buffer.from(pass.split(".")[0] ?? "", "base64url").toString("utf8"));
		await call("/workflow/wishlist-summary", {}, `NiceList ${pass}`);
		assert.deepEqual(seen.at(-1), {
			task: "wishlist-summary",
			status: 403,
			run: claims.run,
			error: "this pass does not name an approved sandbox policy",
		});
		await call("/workflow/wishlist-summary", {});
		assert.equal(seen.at(-1)?.status, 401);
		assert.equal(seen.at(-1)?.run, undefined);
	});

	it("keeps the operator's routes to the operator", async () => {
		assert.equal((await call("/admin/runs", {})).status, 401);
		assert.equal((await call("/admin/runs", {}, "Bearer wrong-token-of-length")).status, 401);
		const res = await fetch(`${base}/admin/verdicts`);
		assert.equal(res.status, 401);
	});

	it("refuses a malformed policy and a malformed body", async () => {
		const bad = await call("/admin/runs", { policy: { name: "x", hash: "short" } }, `Bearer ${ADMIN}`);
		assert.equal(bad.status, 400);
		const res = await fetch(`${base}/admin/runs`, {
			method: "POST",
			headers: { authorization: `Bearer ${ADMIN}` },
			body: "not json",
		});
		assert.equal(res.status, 400);
	});
});
