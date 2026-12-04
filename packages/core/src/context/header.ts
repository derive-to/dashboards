import { canonical } from "../value/canonical";

// A host's context: one JSON value a host sets on its provider, sent with every request in one
// header, checked and resolved by the host on its server. The kit never reads inside it; it
// carries it, keys answers and seals by it, and refuses what it cannot carry. This module is the
// one owner of how it travels, on both sides.

/** The request header a host's context travels in. */
export const CONTEXT_HEADER = "x-dashboards-context";

/** The most bytes the header may hold, encoded. Far above any view; well under proxy limits. */
export const CONTEXT_MOST_BYTES = 6144;

/** The most levels of nesting a context may have. */
export const CONTEXT_MOST_DEPTH = 32;

/** JSON as the kit carries it. */
export type Json =
	| null
	| boolean
	| number
	| string
	| readonly Json[]
	| { readonly [k: string]: Json };

/** Why a value cannot be carried as a context: what is wrong, and where. */
export class ContextShapeError extends Error {
	readonly code: "CONTEXT_INVALID" | "CONTEXT_TOO_LARGE";
	constructor(code: "CONTEXT_INVALID" | "CONTEXT_TOO_LARGE", message: string) {
		super(message);
		this.name = "ContextShapeError";
		this.code = code;
	}
}

const where = (path: readonly (string | number)[]) =>
	path.length === 0 ? "the context" : `context.${path.join(".")}`;

/**
 * A value as plain JSON, or a refusal naming where it is not. An object's own `undefined` fields
 * are left out, as `JSON.stringify` leaves them; anything JSON would change instead (a number
 * that is not finite, a hole or `undefined` in a list, an object with `toJSON`, a `Map`, a `Date`,
 * a `bigint`, a function) is refused, never coerced. The result is frozen.
 */
export function admitJson(value: unknown, path: (string | number)[] = []): Json {
	if (path.length > CONTEXT_MOST_DEPTH)
		throw new ContextShapeError("CONTEXT_INVALID", `${where(path)} is nested too deep.`);
	if (value === null || typeof value === "boolean" || typeof value === "string") return value;
	if (isFiniteNumber(value)) return value;
	if (Array.isArray(value)) return admitList(value, path);
	if (isPlainObject(value)) return admitObject(value, path);
	return notJson(value, path);
}

const isFiniteNumber = (value: unknown): value is number =>
	typeof value === "number" && Number.isFinite(value);

const isPlainObject = (value: unknown): value is object =>
	typeof value === "object" && value !== null && isPlain(value);

function notJson(value: unknown, path: (string | number)[]): never {
	const what = typeof value === "number" ? "is not a finite number" : "is not JSON";
	throw new ContextShapeError("CONTEXT_INVALID", `${where(path)} ${what}.`);
}

function admitList(value: readonly unknown[], path: (string | number)[]): Json {
	const items: Json[] = [];
	for (let i = 0; i < value.length; i++) {
		if (!(i in value) || value[i] === undefined)
			throw new ContextShapeError("CONTEXT_INVALID", `${where([...path, i])} is empty.`);
		items.push(admitJson(value[i], [...path, i]));
	}
	return Object.freeze(items);
}

function admitObject(value: object, path: (string | number)[]): Json {
	const out: Record<string, Json> = {};
	for (const [key, item] of Object.entries(value)) {
		// Defined, not assigned: a key named `__proto__` is a field like any other, never the prototype.
		if (item !== undefined)
			Object.defineProperty(out, key, {
				value: admitJson(item, [...path, key]),
				enumerable: true,
				configurable: true,
				writable: true,
			});
	}
	return Object.freeze(out);
}

/** An object JSON writes as its own fields: a plain one, with no `toJSON` that writes something else. */
function isPlain(value: object): boolean {
	const proto: unknown = Object.getPrototypeOf(value);
	return (
		(proto === Object.prototype || proto === null) &&
		typeof Reflect.get(value, "toJSON") !== "function"
	);
}

const toBase64Url = (bytes: Uint8Array): string => {
	let binary = "";
	for (const byte of bytes) binary += String.fromCodePoint(byte);
	return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
};

const fromBase64Url = (text: string): Uint8Array => {
	const binary = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
	return Uint8Array.from(binary, (c) => c.codePointAt(0) ?? 0);
};

/** A context as its header carries it: base64url of its JSON. Refused when it is not JSON or too large. */
export function encodeContext(value: unknown): string {
	const json = JSON.stringify(admitJson(value));
	const encoded = toBase64Url(new TextEncoder().encode(json));
	if (encoded.length > CONTEXT_MOST_BYTES)
		throw new ContextShapeError(
			"CONTEXT_TOO_LARGE",
			`The context is ${encoded.length} bytes encoded; at most ${CONTEXT_MOST_BYTES}.`,
		);
	return encoded;
}

/**
 * The context a header carries: its length checked before decoding, then JSON, then its depth.
 * A header that does not read is refused with no part of what was sent in the message.
 */
export function decodeContext(header: string): Json {
	if (header.length > CONTEXT_MOST_BYTES)
		throw new ContextShapeError(
			"CONTEXT_TOO_LARGE",
			`The context is over ${CONTEXT_MOST_BYTES} bytes.`,
		);
	let parsed: unknown;
	try {
		parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(fromBase64Url(header)));
	} catch {
		throw new ContextShapeError("CONTEXT_INVALID", "The context header does not read as JSON.");
	}
	return admitJson(parsed);
}

/**
 * The key a context is compared and cached by: its canonical JSON, tagged so that no context and
 * a context of `null` differ. Equal content gives an equal key, whatever its keys' order.
 */
export const contextKeyOf = (value?: Json): string =>
	value === undefined ? "absent" : `json:${canonical(value)}`;
