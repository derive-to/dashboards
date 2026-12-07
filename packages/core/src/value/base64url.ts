/**
 * Text as base64url (RFC 4648 §5, no padding) of its UTF-8 bytes, and back: how the library
 * writes JSON where only a URL's or a header's characters may go (a context header, a records
 * cursor, a chart in a link).
 */
export function toBase64Url(text: string): string {
	const bytes = new TextEncoder().encode(text);
	const binary = Array.from(bytes, (b) => String.fromCodePoint(b)).join("");
	return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
}

/** The text base64url holds; throws when it is not base64url or not UTF-8. */
export function fromBase64Url(text: string): string {
	const binary = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
	const bytes = Uint8Array.from(binary, (c) => c.codePointAt(0) ?? 0);
	return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}
