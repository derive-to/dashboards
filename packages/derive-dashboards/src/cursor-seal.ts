import {
	canonical,
	type Principal,
	principalTenant,
	type WireQuery,
} from "@derive-to/dashboards-core";
import { EngineError } from "@derive-to/dashboards-core/engine";

/** The AES key WebCrypto gives, under any runtime's types. */
type SealKey = Awaited<ReturnType<typeof crypto.subtle.importKey>>;

// What the server hands a client to send back as it came: a records cursor (the last row's
// order and key values), a drill's selection (the values of the mark clicked) and a drill's
// execution (its pinned range). Each leaves sealed (AES-GCM), bound to what it was made for:
// its purpose, the viewer's tenant and the query or origin. A client can neither read one nor
// forge one, nor use one made for one thing as another; one that does not open is refused.

/** The key that seals: from `options.secret`, or one made for this process. */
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

/** What a sealed text is bound to: its purpose, the viewer's tenant, and what it was made for. */
export type Binding = {
	purpose: "cursor" | "selection" | "execution";
	principal: Principal;
	on: unknown;
};

const boundTo = (b: Binding) =>
	new TextEncoder().encode(
		canonical({ purpose: b.purpose, tenant: principalTenant(b.principal), on: b.on }),
	);

/** A text sealed for one purpose, tenant and subject. */
export async function seal(key: SealKey, text: string, binding: Binding): Promise<string> {
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const sealed = await crypto.subtle.encrypt(
		{ name: "AES-GCM", iv, additionalData: boundTo(binding) },
		key,
		new TextEncoder().encode(text),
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
		return new TextDecoder().decode(opened);
	} catch {
		return undefined;
	}
}

type At = { principal: Principal; query: WireQuery };

export function sealCursor(key: SealKey, cursor: string, at: At): Promise<string> {
	return seal(key, cursor, { purpose: "cursor", principal: at.principal, on: at.query });
}

export async function openCursor(key: SealKey, sealed: string, at: At): Promise<string> {
	const opened = await unseal(key, sealed, {
		purpose: "cursor",
		principal: at.principal,
		on: at.query,
	});
	if (opened !== undefined) return opened;
	throw new EngineError(
		"CURSOR_INVALID",
		"The records cursor is not one this view gave, or it has expired: start again from the first page.",
	);
}
