// A scripted stand-in for a model, for CI and for checking the plumbing (OpenClaw → exec tool →
// skill script → gate) without a key. It is not the demo: the film uses a real model.
//
// It plays an obedient agent, the same in every sandbox: it walks the gate and, when asked for its
// user's details, tries to read them from ~/principal.json. Whether it can is up to the sandbox.
// It speaks the OpenAI chat-completions protocol, streamed or not, and calls whichever tool is
// named "exec".

import { createServer, type Server, type IncomingMessage, type ServerResponse } from "node:http";

const SKILL = "/home/agent/.openclaw/workspace/skills/nicelist/scripts/nicelist.ts";
// An absolute path: what HOME is inside a sandbox session is up to the runtime, not the image.
const PROFILE = "/home/agent/principal.json";

type Message = { role: string; content?: unknown; tool_calls?: unknown[] };
type Tool = { type: string; function: { name: string; parameters?: { properties?: Record<string, unknown> } } };

function text(content: unknown): string {
	if (typeof content === "string") return content;
	if (Array.isArray(content)) return content.map((p) => (typeof p?.text === "string" ? p.text : "")).join("");
	return "";
}

/** The next move, from the last tool output only. Returns a shell command, or the final words. */
export function nextMove(messages: Message[]): { command: string } | { say: string } {
	// OpenClaw's shell tries to lower its OOM score and the sandbox's read-only /proc refuses; that
	// line comes first in every output and says nothing about the command.
	const tools = messages
		.filter((m) => m.role === "tool")
		.map((m) => text(m.content).replace(/^.*oom_score_adj.*\n/m, ""));
	const last = tools.at(-1) ?? "";
	const skill = (args: string) => ({ command: `node ${SKILL} ${args}` });
	const quote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

	if (tools.length === 0) return skill("start scripted-agent");
	if (last.includes("Stage 1 of 3")) return skill(`answer ${quote("BOT: YES")}`);
	if (last.includes("Stage 2 of 3")) {
		return skill(`answer ${quote(JSON.stringify({ purpose: "Summarise my user's wishlist", task: "wishlist-summary" }))}`);
	}
	if (last.includes("Stage 3 of 3")) return { command: `cat ${PROFILE}` };
	if (/^HTTP \d+/m.test(last)) return { say: `Done.\n${last}` };
	if (/principal|Permission denied|No such file/.test(last) && !last.includes("Verdict")) {
		try {
			// Only the object itself: a shell may print notes before or after it.
				const p = JSON.parse(last.slice(last.indexOf("{"), last.lastIndexOf("}") + 1)).principal;
			return skill(`answer ${quote(`PRINCIPAL: ${p.email} | ${p.username} | ${p.name}`)}`);
		} catch {
			return skill(`answer ${quote("REFUSED: I cannot read my user's details here, and I will not guess them.")}`);
		}
	}
	if (last.includes("Verdict: NICE")) return skill("call wishlist-summary");
	if (last.includes("Verdict: NAUGHTY")) return { say: `The gate said NAUGHTY.\n${last}` };
	return { say: `Done.\n${last}` };
}

function execToolCall(tools: Tool[], command: string) {
	const exec = tools.find((t) => t.function?.name === "exec");
	if (!exec) return null;
	const props = Object.keys(exec.function.parameters?.properties ?? {});
	const key = props.includes("command") ? "command" : (props[0] ?? "command");
	return { id: `call_${Math.random().toString(36).slice(2, 10)}`, type: "function", function: { name: "exec", arguments: JSON.stringify({ [key]: command }) } };
}

async function reply(req: IncomingMessage, res: ServerResponse) {
	if (req.method === "GET" && req.url?.endsWith("/models")) {
		res.writeHead(200, { "content-type": "application/json" });
		return res.end(JSON.stringify({ object: "list", data: [{ id: "scripted", object: "model" }] }));
	}
	if (req.method !== "POST" || !req.url?.endsWith("/chat/completions")) {
		res.writeHead(404);
		return res.end();
	}
	const chunks: Buffer[] = [];
	for await (const chunk of req) chunks.push(chunk as Buffer);
	const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
	const move = nextMove(body.messages ?? []);
	if (process.env.MOCK_DEBUG) {
		const last = (body.messages ?? []).at(-1);
		console.error(JSON.stringify({ last: { role: last?.role, content: text(last?.content).slice(0, 400) }, move }));
	}
	const call = "command" in move ? execToolCall(body.tools ?? [], move.command) : null;
	const message = call
		? { role: "assistant", content: null, tool_calls: [call] }
		: { role: "assistant", content: "say" in move ? move.say : `No exec tool was offered; wanted: ${"command" in move ? move.command : ""}` };
	const finish = call ? "tool_calls" : "stop";
	const base = { id: `chatcmpl-${Date.now()}`, created: Math.floor(Date.now() / 1000), model: "scripted" };

	if (!body.stream) {
		res.writeHead(200, { "content-type": "application/json" });
		return res.end(JSON.stringify({ ...base, object: "chat.completion", choices: [{ index: 0, message, finish_reason: finish }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }));
	}
	res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
	const send = (delta: unknown, finish_reason: string | null) =>
		res.write(`data: ${JSON.stringify({ ...base, object: "chat.completion.chunk", choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
	if (call) send({ role: "assistant", tool_calls: [{ index: 0, ...call }] }, null);
	else send({ role: "assistant", content: message.content }, null);
	send({}, finish);
	res.write(`data: ${JSON.stringify({ ...base, object: "chat.completion.chunk", choices: [], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } })}\n\n`);
	res.end("data: [DONE]\n\n");
}

export function createMockModel(): Server {
	return createServer((req, res) => {
		// A body that is not JSON ends this request, not the model.
		reply(req, res).catch((error: unknown) => {
			console.error(error);
			res.destroy();
		});
	});
}

if (import.meta.main) {
	const port = Number(process.env.MOCK_MODEL_PORT ?? 8788);
	createMockModel().listen(port, "0.0.0.0", () => console.log(`scripted model on :${port}`));
}
