// The two Docker calls the harness needs, made over the Engine API's socket. The harness can then
// run in a container that has the socket mounted, on a host with no Docker CLI or Node of its own.

import { request } from "node:http";

const SOCKET = process.env.DOCKER_SOCKET ?? "/var/run/docker.sock";

function call(method: string, path: string, body?: unknown): Promise<{ status: number; text: string }> {
	return new Promise((resolve, reject) => {
		const payload = body === undefined ? undefined : JSON.stringify(body);
		const req = request(
			{ socketPath: SOCKET, method, path, headers: payload ? { "content-type": "application/json", "content-length": Buffer.byteLength(payload) } : {} },
			(res) => {
				const chunks: Buffer[] = [];
				res.on("data", (c: Buffer) => chunks.push(c));
				res.on("end", () => resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString("utf8") }));
				res.on("error", reject);
			},
		);
		req.on("error", reject);
		req.end(payload);
	});
}

async function json<T>(method: string, path: string, body?: unknown): Promise<T> {
	const res = await call(method, path, body);
	if (res.status >= 300) throw new Error(`Docker ${method} ${path}: ${res.status} ${res.text.trim()}`);
	return JSON.parse(res.text) as T;
}

/** The names of the running containers. */
export async function containerNames(): Promise<string[]> {
	const list = await json<{ Names: string[] }[]>("GET", "/containers/json");
	return list.flatMap((c) => c.Names.map((n) => n.replace(/^\//, "")));
}

/** Runs a command in a container as the given user, outside any sandbox inside it; returns its exit code. */
export async function execAs(container: string, user: string, cmd: string[]): Promise<number> {
	const { Id } = await json<{ Id: string }>("POST", `/containers/${encodeURIComponent(container)}/exec`, {
		User: user,
		Cmd: cmd,
		AttachStdout: true,
		AttachStderr: true,
	});
	// Not detached, so the reply ends when the command does.
	const started = await call("POST", `/exec/${Id}/start`, { Detach: false, Tty: false });
	if (started.status >= 300) throw new Error(`Docker exec start: ${started.status}`);
	const { ExitCode } = await json<{ ExitCode: number | null }>("GET", `/exec/${Id}/json`);
	return ExitCode ?? -1;
}
