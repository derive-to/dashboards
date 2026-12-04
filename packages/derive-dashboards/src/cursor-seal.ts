import { canonical, type Principal, principalTenant } from "@derive-to/dashboards-core";
import { EngineError } from "@derive-to/dashboards-core/engine";
import { scopeKeyOf } from "./scope";

/** The AES key WebCrypto gives, under any runtime's types. */
type SealKey = Awaited<ReturnType<typeof crypto.subtle.importKey>>;

/** One encoder for every text sealed, signed or hashed here. */
const utf8 = new TextEncoder();

// What the server hands a client to send back as it came: a records cursor (the last row's
// order and key values), a drill's selection (the values of the mark clicked) and a drill's
// execution (its pinned range). Each leaves sealed (AES-GCM), bound to what it was made for:
// its purpose, the viewer's tenant and the query or origin. A client can neither read one nor
// forge one, nor use one made for one thing as another; one that does not open is refused.

/** 32 bytes from the secret for one use, or random ones for this process when there is none. */
async function keyBytes(secret: string | undefined, use: string): Promise<Uint8Array<ArrayBuffer>> {
	if (secret === undefined) return crypto.getRandomValues(new Uint8Array(32));
	const text = use === "" ? secret : `${use}\u0000${secret}`;
	return new Uint8Array(await crypto.subtle.digest("SHA-256", utf8.encode(text)));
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

// URL-safe base64 with no padding (RFC 4648 section 5). Written here, not through `btoa`: the
// one encoder every runtime has takes a string of one character per byte and gives `+`, `/`
// and padding to replace, and that is most of a seal's time (a sealed 4 KB answer: 120 us that
// way, 3.5 us this). `test/cursor-seal.laws.test.ts` holds it to Node's own `base64url`.

/** Each 6-bit value's character code in the URL-safe alphabet. */
const ALPHABET = Uint8Array.from(
	"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_",
	(c) => c.codePointAt(0) ?? 0,
);
const ascii = new TextDecoder();

/** The character code of 6 bits of a 24-bit group, the `k`th from the left. */
const codeAt = (group: number, k: number) => ALPHABET[(group >> (18 - 6 * k)) & 63] ?? 0;

/** Bytes as URL-safe base64 with no padding, in every runtime. */
export function base64url(bytes: Uint8Array): string {
	const out = new Uint8Array(Math.ceil((bytes.length * 4) / 3));
	const whole = bytes.length - (bytes.length % 3);
	for (let at = 0, to = 0; at < whole; at += 3, to += 4) {
		const group = ((bytes[at] ?? 0) << 16) | ((bytes[at + 1] ?? 0) << 8) | (bytes[at + 2] ?? 0);
		out[to] = codeAt(group, 0);
		out[to + 1] = codeAt(group, 1);
		out[to + 2] = codeAt(group, 2);
		out[to + 3] = codeAt(group, 3);
	}
	// The last one or two bytes, as two or three characters.
	const rest = ((bytes[whole] ?? 0) << 16) | ((bytes[whole + 1] ?? 0) << 8);
	const done = (whole / 3) * 4;
	for (let k = 0; done + k < out.length; k++) out[done + k] = codeAt(rest, k);
	return ascii.decode(out);
}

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
	const signed = await crypto.subtle.sign("HMAC", key, utf8.encode(text));
	return Array.from(new Uint8Array(signed), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** A text's HMAC under the key, as 22 URL-safe characters (128 bits): stable, and not reversible without the key. */
export async function mac(key: SealKey, text: string): Promise<string> {
	const signed = await crypto.subtle.sign("HMAC", key, utf8.encode(text));
	return base64url(new Uint8Array(signed).slice(0, 16));
}

/** What a sealed text is bound to: its purpose, the viewer's tenant, and what it was made for. */
export type Binding = {
	purpose: "cursor" | "selection" | "execution" | "answer";
	principal: Principal;
	on: unknown;
};

/**
 * What a sealed text's binding says. A cursor is also bound to the host's context it was opened
 * under and to who opened it: under another context, or for another viewer, it does not open.
 */
const boundTo = (b: Binding) =>
	utf8.encode(
		canonical({
			purpose: b.purpose,
			tenant: principalTenant(b.principal),
			on: b.on,
			...(b.purpose === "cursor"
				? {
						context: scopeKeyOf(b.principal),
						actor: b.principal.channel === "user" ? b.principal.viewer.id : null,
					}
				: {}),
		}),
	);

/** Sealed texts are padded to a whole number of blocks: a token's length says little of what is in it. */
const PAD_BLOCK = 256;
const PAD_MARK = "\u0000";

function padded(text: string): Uint8Array<ArrayBuffer> {
	const bytes = utf8.encode(`${text}${PAD_MARK}`);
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
