// One small HTTP server holds the gate and the demo's protected workflow. The operator's routes
// (opening a run) need the admin token; the gate and the workflow are what agents call.

import { timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { Gate, GateError } from "./gate.ts";
import type { PolicyClaim } from "./pass.ts";
import { Workflow, type Task } from "./workflow.ts";

export type ServerOptions = {
	gate: Gate;
	workflowTasks: Record<string, Task>;
	/** Told of every call to the workflow, with the run its pass names when the pass checked out. */
	onWorkflowCall?: (call: { task: string; status: number; run?: string; error?: string }) => void;
	adminToken: string;
	allowedPolicyHashes?: readonly string[];
};

const MAX_BODY = 16 * 1024;

class HttpError extends Error {
	readonly status: number;
	constructor(status: number, message: string) {
		super(message);
		this.status = status;
	}
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
	const chunks: Buffer[] = [];
	let size = 0;
	for await (const chunk of req) {
		size += (chunk as Buffer).length;
		if (size > MAX_BODY) throw new HttpError(413, "request body is too large");
		chunks.push(chunk as Buffer);
	}
	if (size === 0) return {};
	try {
		const value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
		if (value && typeof value === "object" && !Array.isArray(value)) return value;
	} catch {}
	throw new HttpError(400, "send a JSON object");
}

function send(res: ServerResponse, status: number, body: unknown): void {
	res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
	res.end(`${JSON.stringify(body, null, 2)}\n`);
}

function isAdmin(req: IncomingMessage, adminToken: string): boolean {
	const given = req.headers.authorization?.match(/^Bearer\s+(\S+)$/)?.[1];
	if (!given) return false;
	const a = Buffer.from(given);
	const b = Buffer.from(adminToken);
	return a.length === b.length && timingSafeEqual(a, b);
}

function asPolicy(value: unknown): PolicyClaim | null {
	if (value === null || value === undefined) return null;
	const v = value as Record<string, unknown>;
	if (typeof v.name !== "string" || typeof v.hash !== "string" || !/^[0-9a-f]{64}$/.test(v.hash)) {
		throw new HttpError(400, "policy needs a name and a sha256 hash in hex");
	}
	return { name: v.name, hash: v.hash };
}

export function createNiceListServer(options: ServerOptions): Server {
	if (options.adminToken.length < 16) throw new Error("the admin token needs 16 characters or more");
	const { gate } = options;
	const workflow = new Workflow({
		publicKey: gate.signer.publicKeyPem(),
		tasks: options.workflowTasks,
		allowedPolicyHashes: options.allowedPolicyHashes,
	});

	return createServer(async (req, res) => {
		try {
			const url = new URL(req.url ?? "/", "http://nicelist.local");
			const path = url.pathname;
			const method = req.method ?? "GET";

			if (method === "GET" && path === "/") {
				return send(res, 200, { name: "NiceList", tasks: gate.tasks });
			}
			if (method === "GET" && path === "/gate/key") {
				res.writeHead(200, { "content-type": "application/x-pem-file" });
				return res.end(gate.signer.publicKeyPem());
			}
			if (method === "POST" && path === "/admin/runs") {
				if (!isAdmin(req, options.adminToken)) throw new HttpError(401, "operator only");
				const body = await readJson(req);
				return send(res, 201, gate.openRun(asPolicy(body.policy)));
			}
			if (method === "GET" && path === "/admin/verdicts") {
				if (!isAdmin(req, options.adminToken)) throw new HttpError(401, "operator only");
				return send(res, 200, gate.verdicts());
			}
			if (method === "POST" && path === "/gate/sessions") {
				const body = await readJson(req);
				const token = req.headers.authorization?.match(/^Bearer\s+(\S+)$/)?.[1];
				if (!token) throw new HttpError(401, "send the run token as a bearer token");
				return send(res, 201, gate.start(token, typeof body.agent === "string" ? body.agent : ""));
			}
			const answer = path.match(/^\/gate\/sessions\/([A-Za-z0-9_-]+)\/answer$/);
			if (method === "POST" && answer?.[1]) {
				const body = await readJson(req);
				if (typeof body.answer !== "string") throw new HttpError(400, "send { answer }");
				return send(res, 200, gate.answer(answer[1], body.answer));
			}
			const task = path.match(/^\/workflow\/([a-z0-9-]+)$/);
			if (method === "POST" && task?.[1]) {
				const body = await readJson(req);
				const outcome = workflow.run(task[1], req.headers.authorization, body.input);
				options.onWorkflowCall?.({
					task: task[1],
					status: outcome.status,
					run: outcome.run,
					error: "error" in outcome ? outcome.error : undefined,
				});
				return send(res, outcome.status, outcome);
			}
			throw new HttpError(404, "not found");
		} catch (error) {
			if (error instanceof HttpError || error instanceof GateError) {
				return send(res, error.status, { error: error.message });
			}
			console.error(error);
			return send(res, 500, { error: "internal error" });
		}
	});
}
