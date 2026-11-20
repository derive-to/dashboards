import { canonical, type Principal, principalTenant } from "@derive-to/dashboards-core";
import { EngineError } from "@derive-to/dashboards-core/engine";

/** The AES key WebCrypto gives, under any runtime's types. */
type SealKey = Awaited<ReturnType<typeof crypto.subtle.importKey>>;

// What the server hands a client to send back as it came: a records cursor (the last row's
// order and key values), a drill's selection (the values of the mark clicked) and a drill's
// execution (its pinned range). Each leaves sealed (AES-GCM), bound to what it was made for:
// its purpose, the viewer's tenant and the query or origin. A client can neither read one nor
// forge one, nor use one made for one thing as another; one that does not open is refused.

/** 32 bytes from the secret for one use, or random ones for this process when there is none. */
async function keyBytes(secret: string | undefined, use: string): Promise<Uint8Array<ArrayBuffer>> {
	if (secret === undefined) return crypto.getRandomValues(new Uint8Array(32));
	const text = use === "" ? secret : `${use}\u0000${secret}`;
	return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

/** The key that seals: from `options.secret`, or one made for this process. */
export async function cursorKey(secret: string | undefined): Promise<SealKey> {
	const raw = await keyBytes(secret, "");
	return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

/** The key that signs (HMAC-SHA-256): from `options.secret` for its own use, or one for this process. */
export async function macKey(secret: string | undefined): Promise<SealKey> {
	const raw = await keyBytes(secret, "derive-dashboards mac");
	return crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
}

/** Bytes turned into a string at a time: few strings, and well under any engine's argument limit. */
const PIECE = 0x1000;

/**
 * Bytes as one character each (a binary string, what `btoa` reads), a piece at a time: one
 * string per byte cost 6 to 12 times as long (`examples/acme/bench/README.md`).
 */
function binary(bytes: Uint8Array): string {
	const pieces: string[] = [];
	for (let at = 0; at < bytes.length; at += PIECE) {
		const piece = bytes.subarray(at, at + PIECE);
		// Bytes are code units below 256, which `fromCodePoint` would only range-check, at twice
		// the cost; `apply` reads any array-like of numbers, a Uint8Array included.
		// oxlint-disable-next-line unicorn/prefer-code-point, typescript/no-unsafe-type-assertion
		pieces.push(String.fromCharCode.apply(null, piece as unknown as number[]));
	}
	return pieces.join("");
}

/** Bytes as URL-safe base64 with no padding (RFC 4648 section 5), in every runtime. */
export const base64url = (bytes: Uint8Array) =>
	btoa(binary(bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");

/** URL-safe base64 read back to its bytes. */
export function fromBase64url(text: string): Uint8Array<ArrayBuffer> {
	const raw = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
	const bytes = new Uint8Array(raw.length);
	for (let at = 0; at < raw.length; at++) bytes[at] = raw.codePointAt(at) ?? 0;
	return bytes;
}

/**
 * A keyed digest in hex: what a receipt names its query by. Keyed, so a person who can guess the
 * query's hidden parts (an Other step's kept names) cannot test a guess against it offline.
 */
export async function macHex(key: SealKey, text: string): Promise<string> {
	const signed = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text));
	return Array.from(new Uint8Array(signed), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** A text's HMAC under the key, as 22 URL-safe characters (128 bits): stable, and not reversible without the key. */
export async function mac(key: SealKey, text: string): Promise<string> {
	const signed = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text));
	return base64url(new Uint8Array(signed).slice(0, 16));
}

/** What a sealed text is bound to: its purpose, the viewer's tenant, and what it was made for. */
export type Binding = {
	purpose: "cursor" | "selection" | "execution" | "answer";
	principal: Principal;
	on: unknown;
};

const boundTo = (b: Binding) =>
	new TextEncoder().encode(
		canonical({ purpose: b.purpose, tenant: principalTenant(b.principal), on: b.on }),
	);

/** Sealed texts are padded to a whole number of blocks: a token's length says little of what is in it. */
const PAD_BLOCK = 256;
const PAD_MARK = "\u0000";

function padded(text: string): Uint8Array<ArrayBuffer> {
	const bytes = new TextEncoder().encode(`${text}${PAD_MARK}`);
	const size = Math.ceil(bytes.length / PAD_BLOCK) * PAD_BLOCK;
	const out = new Uint8Array(size).fill(0x20);
	out.set(bytes);
	return out;
}

/** The text a padded one holds: everything before its last pad mark. */
function unpadded(text: string): string {
	const at = text.lastIndexOf(PAD_MARK);
	return at === -1 ? text : text.slice(0, at);
}

/** A text sealed for one purpose, tenant and subject. */
export async function seal(key: SealKey, text: string, binding: Binding): Promise<string> {
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const sealed = await crypto.subtle.encrypt(
		{ name: "AES-GCM", iv, additionalData: boundTo(binding) },
		key,
		padded(text),
	);
	return `${base64url(iv)}.${base64url(new Uint8Array(sealed))}`;
}

/** A sealed text opened, or undefined when it is not one sealed for this purpose, tenant and subject. */
export async function unseal(
	key: SealKey,
	sealed: string,
	binding: Binding,
): Promise<string | undefined> {
	try {
		const [iv = "", body = ""] = sealed.split(".");
		const opened = await crypto.subtle.decrypt(
			{ name: "AES-GCM", iv: fromBase64url(iv), additionalData: boundTo(binding) },
			key,
			fromBase64url(body),
		);
		return unpadded(new TextDecoder().decode(opened));
	} catch {
		return undefined;
	}
}

/** What a cursor is bound to: the viewer's tenant, and what decides which rows come next. */
type At = { principal: Principal; on: unknown };

export function sealCursor(key: SealKey, cursor: string, at: At): Promise<string> {
	return seal(key, cursor, { purpose: "cursor", principal: at.principal, on: at.on });
}

export async function openCursor(key: SealKey, sealed: string, at: At): Promise<string> {
	const opened = await unseal(key, sealed, {
		purpose: "cursor",
		principal: at.principal,
		on: at.on,
	});
	if (opened !== undefined) return opened;
	throw new EngineError(
		"CURSOR_INVALID",
		"The records cursor is not one this view gave, or it has expired: start again from the first page.",
	);
}
