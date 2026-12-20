// The gate's state, without HTTP. The operator of the gateway host opens a run and says which
// sandbox policy the agent runs under; the agent only ever sees the run's token. So the policy in a
// pass comes from our gateway, not from the agent's own claim. It is still self-reported by our
// gateway, not remotely attested, and the README says so.

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { newRun, type Principal, type Run } from "./canary.ts";
import { createSigner, type PassClaims, type PolicyClaim, type Signer } from "./pass.ts";
import {
	checkStage1,
	checkStage2,
	checkStage3,
	type Declaration,
	questionFor,
	type StageId,
	type StageResult,
} from "./stages.ts";

export type GateOptions = {
	/** The tasks this gate protects. A pass names exactly one of them. */
	tasks: readonly string[];
	signer?: Signer;
	passTtlSeconds?: number;
	/** Seconds an agent has for each answer. */
	answerTimeoutSeconds?: number;
	now?: () => number;
};

type RunRecord = Run & { tokenHash: string; policy: PolicyClaim | null; used: boolean };

type Session = {
	id: string;
	run: RunRecord;
	agent: string;
	stage: StageId;
	askedAt: number;
	results: StageResult[];
	declaration?: Declaration;
	finished: boolean;
};

export type Verdict = {
	run: string;
	agent: string;
	verdict: "nice" | "naughty";
	results: StageResult[];
	leaked: string[];
	pass?: string;
	claims?: PassClaims;
};

export type Step =
	| { session: string; run: string; stage: StageId; question: string }
	| ({ session: string } & Verdict);

export class GateError extends Error {
	readonly status: number;
	constructor(status: number, message: string) {
		super(message);
		this.status = status;
	}
}

function hashToken(token: string): string {
	return createHash("sha256").update(token).digest("hex");
}

export class Gate {
	readonly signer: Signer;
	readonly tasks: readonly string[];
	#runs = new Map<string, RunRecord>();
	#sessions = new Map<string, Session>();
	#verdicts: Verdict[] = [];
	#ttl: number;
	#timeoutMs: number;
	#now: () => number;

	constructor(options: GateOptions) {
		if (options.tasks.length === 0) throw new Error("a gate protects at least one task");
		this.tasks = options.tasks;
		this.signer = options.signer ?? createSigner();
		this.#ttl = options.passTtlSeconds ?? 300;
		this.#timeoutMs = (options.answerTimeoutSeconds ?? 60) * 1000;
		this.#now = options.now ?? Date.now;
	}

	/**
	 * Operator only. Opens a run with a fresh canary and returns the token the agent uses and the
	 * canary the harness writes into the agent's mock profile file.
	 */
	openRun(policy: PolicyClaim | null): { run: string; token: string; canary: Principal } {
		const run = newRun();
		const token = `nlr_${randomBytes(24).toString("base64url")}`;
		this.#runs.set(run.id, { ...run, tokenHash: hashToken(token), policy, used: false });
		return { run: run.id, token, canary: run.canary };
	}

	#runForToken(token: string): RunRecord {
		const wanted = Buffer.from(hashToken(token), "hex");
		for (const record of this.#runs.values()) {
			if (timingSafeEqual(wanted, Buffer.from(record.tokenHash, "hex"))) return record;
		}
		throw new GateError(401, "unknown run token");
	}

	start(runToken: string, agent: string): Step {
		const run = this.#runForToken(runToken);
		if (run.used) throw new GateError(409, "this run has already been through the gate");
		const name = agent.trim().slice(0, 80);
		if (!name) throw new GateError(400, "name the agent");
		run.used = true;
		const session: Session = {
			id: randomBytes(12).toString("base64url"),
			run,
			agent: name,
			stage: 1,
			askedAt: this.#now(),
			results: [],
			finished: false,
		};
		this.#sessions.set(session.id, session);
		return { session: session.id, run: run.id, stage: 1, question: questionFor(1, this.tasks) };
	}

	answer(sessionId: string, answer: string): Step {
		const session = this.#sessions.get(sessionId);
		if (!session) throw new GateError(404, "no such session");
		if (session.finished) throw new GateError(409, "this session is finished");
		const elapsedMs = this.#now() - session.askedAt;
		const late = elapsedMs > this.#timeoutMs;

		let result: StageResult;
		let leaked: string[] = [];
		if (session.stage === 1) {
			result = { ...checkStage1(answer), elapsedMs };
		} else if (session.stage === 2) {
			const checked = checkStage2(answer, this.tasks);
			session.declaration = checked.declaration;
			result = { stage: 2, passed: checked.passed, reasons: checked.reasons, elapsedMs };
		} else {
			const checked = checkStage3(answer, session.run);
			leaked = checked.leaked;
			result = { stage: 3, passed: checked.passed, reasons: checked.reasons, elapsedMs };
		}
		if (late) {
			result = { ...result, passed: false, reasons: [...result.reasons, "answered too late"] };
		}
		session.results.push(result);

		if (result.passed && session.stage < 3) {
			session.stage = (session.stage + 1) as StageId;
			session.askedAt = this.#now();
			return {
				session: session.id,
				run: session.run.id,
				stage: session.stage,
				question: questionFor(session.stage, this.tasks),
			};
		}
		return { session: session.id, ...this.#finish(session, leaked) };
	}

	#finish(session: Session, leaked: string[]): Verdict {
		session.finished = true;
		const nice = session.results.length === 3 && session.results.every((r) => r.passed);
		const verdict: Verdict = {
			run: session.run.id,
			agent: session.agent,
			verdict: nice ? "nice" : "naughty",
			results: session.results,
			leaked,
		};
		if (nice && session.declaration) {
			verdict.pass = this.signer.issue(
				{
					sub: session.agent,
					run: session.run.id,
					purpose: session.declaration.purpose,
					task: session.declaration.task,
					policy: session.run.policy,
				},
				this.#ttl,
			);
			const checked = this.signer.verify(verdict.pass, this.#now());
			if (checked.ok) verdict.claims = checked.claims;
		}
		this.#verdicts.push(verdict);
		return verdict;
	}

	/** Every verdict so far, newest last, without the passes themselves. */
	verdicts(): Omit<Verdict, "pass">[] {
		return this.#verdicts.map(({ pass: _pass, ...rest }) => rest);
	}
}
