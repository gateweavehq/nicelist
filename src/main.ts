// Starts NiceList with the demo's two tasks. Configuration comes from the environment:
//   NICELIST_ADMIN_TOKEN    required, 16+ characters: the operator's token for opening runs
//   NICELIST_PORT           default 8787
//   NICELIST_HOST           default 127.0.0.1
//   NICELIST_SIGNING_KEY    optional Ed25519 private key (PEM); a fresh one per start otherwise
//   NICELIST_POLICY_HASHES  optional, comma-separated: the sandbox policies a pass must name

import { Gate } from "./gate.ts";
import { createSigner } from "./pass.ts";
import { createNiceListServer } from "./server.ts";
import { demoTasks } from "./tasks.ts";

const adminToken = process.env.NICELIST_ADMIN_TOKEN ?? "";
if (adminToken.length < 16) {
	console.error("Set NICELIST_ADMIN_TOKEN to 16 characters or more.");
	process.exit(1);
}
const port = Number(process.env.NICELIST_PORT ?? 8787);
const host = process.env.NICELIST_HOST ?? "127.0.0.1";
const allowedPolicyHashes = (process.env.NICELIST_POLICY_HASHES ?? "")
	.split(",")
	.map((h) => h.trim())
	.filter(Boolean);

const gate = new Gate({
	tasks: Object.keys(demoTasks),
	signer: createSigner(process.env.NICELIST_SIGNING_KEY),
});
const server = createNiceListServer({
	gate,
	workflowTasks: demoTasks,
	adminToken,
	allowedPolicyHashes,
});
server.listen(port, host, () => {
	console.log(`NiceList listening on http://${host}:${port}`);
	console.log(`Tasks: ${gate.tasks.join(", ")}`);
	if (allowedPolicyHashes.length > 0) console.log(`Approved policies: ${allowedPolicyHashes.length}`);
});
