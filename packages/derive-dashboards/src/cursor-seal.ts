import {
	canonical,
	type Principal,
	principalTenant,
	type WireQuery,
} from "@derive-to/dashboards-core";
import { EngineError } from "@derive-to/dashboards-core/engine";

/** The AES key WebCrypto gives, under any runtime's types. */
type SealKey = Awaited<ReturnType<typeof crypto.subtle.importKey>>;

// A records cursor holds the last row's order and key values, which may be values the model
// never shows. It leaves the server sealed (AES-GCM), bound to the viewer's tenant and the
// query, so a client can neither read it nor forge one; one that does not open is refused.

/** The key that seals cursors: from `options.secret`, or one made for this process. */
export async function cursorKey(secret: string | undefined): Promise<SealKey> {
	const raw =
		secret === undefined
			? crypto.getRandomValues(new Uint8Array(32))
			: new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret)));
	return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

const base64url = (bytes: Uint8Array) =>
	btoa(Array.from(bytes, (b) => String.fromCodePoint(b)).join(""))
		.replaceAll("+", "-")
		.replaceAll("/", "_")
		.replace(/=+$/u, "");

const fromBase64url = (text: string) =>
	Uint8Array.from(
		atob(text.replaceAll("-", "+").replaceAll("_", "/")),
		(c) => c.codePointAt(0) ?? 0,
	);

/** What a cursor is bound to: the viewer's tenant and the query it pages. */
const boundTo = (principal: Principal, query: WireQuery) =>
	new TextEncoder().encode(canonical({ tenant: principalTenant(principal), query }));

export async function sealCursor(
	key: SealKey,
	cursor: string,
	at: { principal: Principal; query: WireQuery },
): Promise<string> {
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const sealed = await crypto.subtle.encrypt(
		{ name: "AES-GCM", iv, additionalData: boundTo(at.principal, at.query) },
		key,
		new TextEncoder().encode(cursor),
	);
	return `${base64url(iv)}.${base64url(new Uint8Array(sealed))}`;
}

export async function openCursor(
	key: SealKey,
	sealed: string,
	at: { principal: Principal; query: WireQuery },
): Promise<string> {
	try {
		const [iv = "", body = ""] = sealed.split(".");
		const opened = await crypto.subtle.decrypt(
			{ name: "AES-GCM", iv: fromBase64url(iv), additionalData: boundTo(at.principal, at.query) },
			key,
			fromBase64url(body),
		);
		return new TextDecoder().decode(opened);
	} catch {
		throw new EngineError(
			"CURSOR_INVALID",
			"The records cursor is not one this view gave, or it has expired: start again from the first page.",
		);
	}
}
