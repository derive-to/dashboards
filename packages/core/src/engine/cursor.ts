import { EngineError } from "../error/refusal";
import type { Primitive } from "../types/primitives";

/**
 * A records page's cursor: where its last row is in the records order, its value of each order
 * column and then of each key column, as the store gave them. Opaque to a client, which sends it
 * back as it got it: base64url of the JSON list.
 */
export function encodeCursor(at: readonly Primitive[]): string {
	const bytes = new TextEncoder().encode(JSON.stringify(at));
	const binary = Array.from(bytes, (b) => String.fromCodePoint(b)).join("");
	return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
}

const isPrimitive = (v: unknown): v is Primitive =>
	v === null || typeof v === "string" || typeof v === "boolean" || Number.isFinite(v);

const refused = () =>
	new EngineError(
		"CURSOR_INVALID",
		"The records cursor is not one this view gave: send the `next` of the page before, as it came.",
	);

function parsed(cursor: string): unknown {
	try {
		const binary = atob(cursor.replaceAll("-", "+").replaceAll("_", "/"));
		const bytes = Uint8Array.from(binary, (c) => c.codePointAt(0) ?? 0);
		return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
	} catch {
		throw refused();
	}
}

/** A cursor's values, refused unless it holds one plain value per position (`width`). */
export function decodeCursor(cursor: string, width: number): Primitive[] {
	const values = parsed(cursor);
	if (!Array.isArray(values) || values.length !== width || !values.every((v) => isPrimitive(v)))
		throw refused();
	return values;
}
