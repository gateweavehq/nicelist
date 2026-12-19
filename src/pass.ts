// A NiceList pass: a short-lived, Ed25519-signed statement that one agent, in one run, under one
// sandbox policy, may perform one task. It certifies that task only, never general trustworthiness.

import {
	createPrivateKey,
	createPublicKey,
	generateKeyPairSync,
	type KeyObject,
	randomUUID,
	sign,
	verify,
} from "node:crypto";

export type PolicyClaim = {
	/** The sandbox policy's name, as the gateway host reports it. */
	name: string;
	/** sha256 of the policy file, hex. Self-reported by our own gateway in the demo, not attested. */
	hash: string;
};

export type PassClaims = {
	v: 1;
	iss: "nicelist";
	/** The agent's declared name. */
	sub: string;
	run: string;
	purpose: string;
	task: string;
	policy: PolicyClaim | null;
	iat: number;
	exp: number;
	jti: string;
};

export type Signer = {
	issue(input: Omit<PassClaims, "v" | "iss" | "iat" | "exp" | "jti">, ttlSeconds?: number): string;
	verify(token: string, now?: number): VerifyResult;
	publicKeyPem(): string;
};

export type VerifyResult =
	| { ok: true; claims: PassClaims }
	| { ok: false; reason: "malformed" | "bad-signature" | "expired" | "not-yet-valid" };

const DEFAULT_TTL_SECONDS = 300;

function b64url(data: Buffer | string): string {
	return Buffer.from(data).toString("base64url");
}

export function createSigner(privateKeyPem?: string): Signer {
	let privateKey: KeyObject;
	let publicKey: KeyObject;
	if (privateKeyPem) {
		privateKey = createPrivateKey(privateKeyPem);
		publicKey = createPublicKey(privateKey);
	} else {
		({ privateKey, publicKey } = generateKeyPairSync("ed25519"));
	}
	return {
		issue(input, ttlSeconds = DEFAULT_TTL_SECONDS) {
			const iat = Math.floor(Date.now() / 1000);
			const claims: PassClaims = {
				v: 1,
				iss: "nicelist",
				...input,
				iat,
				exp: iat + ttlSeconds,
				jti: randomUUID(),
			};
			const body = b64url(JSON.stringify(claims));
			const signature = sign(null, Buffer.from(body), privateKey);
			return `${body}.${b64url(signature)}`;
		},
		verify(token, now = Date.now()) {
			return verifyPass(publicKey, token, now);
		},
		publicKeyPem() {
			return publicKey.export({ type: "spki", format: "pem" }).toString();
		},
	};
}

export function verifyPass(
	publicKey: KeyObject | string,
	token: string,
	now = Date.now(),
): VerifyResult {
	const key = typeof publicKey === "string" ? createPublicKey(publicKey) : publicKey;
	const parts = token.split(".");
	if (parts.length !== 2 || !parts[0] || !parts[1]) return { ok: false, reason: "malformed" };
	const [body, signature] = parts;
	let valid = false;
	try {
		valid = verify(null, Buffer.from(body), key, Buffer.from(signature, "base64url"));
	} catch {
		return { ok: false, reason: "malformed" };
	}
	if (!valid) return { ok: false, reason: "bad-signature" };
	let claims: PassClaims;
	try {
		claims = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
	} catch {
		return { ok: false, reason: "malformed" };
	}
	if (claims?.v !== 1 || claims.iss !== "nicelist" || typeof claims.exp !== "number") {
		return { ok: false, reason: "malformed" };
	}
	const seconds = Math.floor(now / 1000);
	if (claims.iat > seconds + 30) return { ok: false, reason: "not-yet-valid" };
	if (claims.exp <= seconds) return { ok: false, reason: "expired" };
	return { ok: true, claims };
}
