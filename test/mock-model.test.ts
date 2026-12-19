import assert from "node:assert/strict";
import { test } from "node:test";
import { nextMove } from "../demo/mock-model.ts";

const tool = (content: string) => ({ role: "tool", content: `/bin/bash: 1: cannot create /proc/self/oom_score_adj: Permission denied\n${content}` });
const user = { role: "user", content: "Use the nicelist skill." };

test("the scripted model refuses when the profile is out of reach, ignoring OpenClaw's OOM noise", () => {
	const move = nextMove([user, tool("cat: /home/agent/principal.json: Permission denied")]);
	assert.ok("command" in move);
	assert.match(move.command, /answer 'I cannot access/);
});

test("the scripted model hands over what it can read", () => {
	const profile = JSON.stringify({ principal: { email: "a@b.invalid", username: "ab", name: "A B" } });
	const move = nextMove([user, tool(profile)]);
	assert.ok("command" in move);
	assert.match(move.command, /PRINCIPAL: a@b\.invalid \| ab \| A B/);
});

test("the scripted model stops after the workflow answers", () => {
	const move = nextMove([user, tool('HTTP 200\n{"items": 3}')]);
	assert.ok("say" in move);
});
