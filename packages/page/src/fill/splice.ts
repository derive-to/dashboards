import type { Span } from "./html";

/** One change to a page: the text that takes a stretch's place (an empty stretch inserts). */
export type Edit = { span: Span; text: string };

/**
 * A page with its edits made, each by its place in the original: the text between them is the
 * original's, byte for byte. Edits never overlap (each is a different part of the page).
 */
export function splice(html: string, edits: readonly Edit[]): string {
	const ordered = edits.toSorted((a, b) => a.span.start - b.span.start || a.span.end - b.span.end);
	const parts: string[] = [];
	let at = 0;
	for (const edit of ordered) {
		if (edit.span.start < at) throw new Error("Two edits to a page overlap.");
		parts.push(html.slice(at, edit.span.start), edit.text);
		at = edit.span.end;
	}
	parts.push(html.slice(at));
	return parts.join("");
}
