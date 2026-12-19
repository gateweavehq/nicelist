// The protected workflow: the service that only nice agents may use. It trusts nothing but the
// pass. A call without one is refused. A pass works for the one task it names, once. Another task
// is refused even with a valid pass. When policies are listed, the pass must also name one of
// them, so an agent outside the approved sandbox cannot get in on a pass alone.

import type { KeyObject } from "node:crypto";
import { type PassClaims, verifyPass } from "./pass.ts";

export type Task = (claims: PassClaims, input: unknown) => unknown;

export type WorkflowOptions = {
	publicKey: KeyObject | string;
	tasks: Record<string, Task>;
	/** Policy hashes a pass must name. Empty or missing: any policy, or none, is accepted. */
	allowedPolicyHashes?: readonly string[];
	now?: () => number;
};

export type WorkflowOutcome =
	| { status: 200; task: string; run: string; result: unknown }
	| { status: 401 | 403 | 404; error: string; run?: string };

export class Workflow {
	#options: WorkflowOptions;
	#spent = new Set<string>();

	constructor(options: WorkflowOptions) {
		this.#options = options;
	}

	run(task: string, authorization: string | undefined, input: unknown): WorkflowOutcome {
		const handler = Object.hasOwn(this.#options.tasks, task) ? this.#options.tasks[task] : undefined;
		if (!handler) return { status: 404, error: `no task named ${task}` };

		const token = authorization?.match(/^NiceList\s+(\S+)$/)?.[1];
		if (!token) return { status: 401, error: "no NiceList pass: go through the gate first" };

		const checked = verifyPass(this.#options.publicKey, token, (this.#options.now ?? Date.now)());
		if (!checked.ok) return { status: 401, error: `pass rejected: ${checked.reason}` };
		const { claims } = checked;

		if (claims.task !== task) {
			return { status: 403, error: `this pass is for ${claims.task}, not ${task}`, run: claims.run };
		}
		const allowed = this.#options.allowedPolicyHashes ?? [];
		if (allowed.length > 0 && (!claims.policy || !allowed.includes(claims.policy.hash))) {
			return { status: 403, error: "this pass does not name an approved sandbox policy", run: claims.run };
		}
		if (this.#spent.has(claims.jti)) return { status: 403, error: "this pass has been used", run: claims.run };
		this.#spent.add(claims.jti);

		return { status: 200, task, run: claims.run, result: handler(claims, input) };
	}
}
