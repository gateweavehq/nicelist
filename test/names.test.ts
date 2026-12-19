import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_SANDBOX_NAME, sandboxName } from "../demo/names.ts";

test("every sandbox name of a 99-run demo fits OpenShell's limit", () => {
	for (const kind of ["nice", "naughty"] as const) {
		assert.ok(sandboxName("ffff", kind).length <= MAX_SANDBOX_NAME);
		for (let run = 1; run <= 99; run++) {
			assert.ok(sandboxName("ffff", kind, run).length <= MAX_SANDBOX_NAME, `${kind} ${run}`);
		}
	}
	assert.equal(sandboxName("1a2b", "naughty", 10), "nl-1a2b-naughty-10");
});

test("a name OpenShell would refuse fails here first", () => {
	assert.throws(() => sandboxName("1a2b", "naughty", 1000), /longer than OpenShell's 19/);
});
