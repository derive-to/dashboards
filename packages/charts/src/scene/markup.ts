// The few pieces of SVG text every node is written with.

/** A number as SVG writes it: two decimals at most. */
export const round = (value: number) => String(Math.round(value * 100) / 100);

/** A path's numbers are written to the tenth of a pixel: a picture shows no finer. */
export const PATH_DIGITS = 1;
export const pathRound = (value: number) => String(Math.round(value * 10) / 10);

/** Whether XML allows a character: tab, line feed and carriage return and nothing else below a space, and no half of a pair. */
function allowed(char: string): boolean {
	const code = char.codePointAt(0) ?? 0;
	if (code === 9 || code === 10 || code === 13) return true;
	// Half of a pair (a label cut in the middle of an emoji) is not a character XML allows.
	if (code >= 0xd8_00 && code <= 0xdf_ff) return false;
	return code >= 32 && code !== 0xff_fe && code !== 0xff_ff;
}

/**
 * A text with nothing to leave out and nothing to escape, as nearly every text of a picture is
 * (path data, numbers, names): every character one XML allows, and none of `&`, `<`, `>`, `"`.
 * Such a text is written as it is, with no pass over its characters one by one.
 */
const PLAIN =
	/^[\t\n\r\u0020\u0021\u0023-\u0025\u0027-\u003B\u003D\u003F-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]*$/u;

/**
 * A text safe inside an element or an attribute. Control characters XML does not allow are
 * left out: a label holding one must not make the whole picture unreadable to a strict reader.
 */
export const escapeText = (text: string) =>
	PLAIN.test(text)
		? text
		: Array.from(text)
				.filter((char) => allowed(char))
				.join("")
				.replaceAll("&", "&amp;")
				.replaceAll("<", "&lt;")
				.replaceAll(">", "&gt;")
				.replaceAll('"', "&quot;");

/**
 * A short stamp of a text (FNV-1a), for the ids of a picture given no prefix: two different
 * pictures on one page get different ids, and the same picture always gets the same ones.
 */
export function stamp(text: string): string {
	let hash = 0x81_1c_9d_c5;
	for (const char of text) hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 0x01_00_01_93);
	return (hash >>> 0).toString(36);
}

export type Attrs = Readonly<Record<string, string | number | undefined>>;

/** Attributes as text; one with no value is left out. */
export const attrs = (given: Attrs) =>
	Object.entries(given)
		.filter(([, value]) => value !== undefined)
		.map(([name, value]) => {
			const text = typeof value === "number" ? round(value) : escapeText(String(value));
			return ` ${name}="${text}"`;
		})
		.join("");
