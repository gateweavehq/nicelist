// OpenShell 0.1.11 refuses sandbox names longer than 19 characters.
export const MAX_SANDBOX_NAME = 19;

/** nl-<4 hex>-<kind>[-<run>]: "nl-1a2b-naughty-10" is 18 characters, and the harness stops at 99 runs. */
export function sandboxName(session: string, kind: "nice" | "naughty", run?: number): string {
	const name = `nl-${session}-${kind}${run === undefined ? "" : `-${run}`}`;
	if (name.length > MAX_SANDBOX_NAME) {
		throw new Error(`sandbox name ${name} is longer than OpenShell's ${MAX_SANDBOX_NAME} characters`);
	}
	return name;
}
