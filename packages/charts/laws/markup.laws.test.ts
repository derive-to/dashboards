import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { escapeText } from "../src/scene/markup";

/**
 * A text is written into a picture safe for a strict reader of XML, by the rule stated here
 * apart from `src`: every character XML allows is kept (tab, line feed, carriage return, and
 * from a space up, but no half of a pair and neither of the two it never allows), the rest are
 * left out, and the four that would end a text or an attribute are escaped. A text with none of
 * those is written as it is, by a faster way that must give the same words.
 */
const kept = (code: number) =>
	code === 9 ||
	code === 10 ||
	code === 13 ||
	(code >= 32 && !(code >= 0xd8_00 && code <= 0xdf_ff) && code !== 0xff_fe && code !== 0xff_ff);

const ESCAPES: Readonly<Record<string, string>> = {
	"&": "&amp;",
	"<": "&lt;",
	">": "&gt;",
	'"': "&quot;",
};

/** The rule, one character at a time. */
const longWay = (text: string) =>
	Array.from(text)
		.filter((char) => kept(char.codePointAt(0) ?? 0))
		.map((char) => ESCAPES[char] ?? char)
		.join("");

/** Texts of every kind: any characters at all, and runs of the ones the rule turns on. */
const texts = fc.oneof(
	fc.string({ unit: "binary", maxLength: 60 }),
	fc.string({ maxLength: 60 }),
	fc
		.array(
			fc.constantFrom(
				"&",
				"<",
				">",
				'"',
				"'",
				"a",
				"M 10 20 L 30 40",
				"\u0000",
				"\u001F",
				"\t",
				"\uD800",
				"\uDFFF",
				"\uFFFE",
				"\uFFFF",
				"\u{1F600}",
				"é",
				"名",
			),
			{ maxLength: 12 },
		)
		.map((parts) => parts.join("")),
);

describe("a text written into a picture", () => {
	it("keeps every character XML allows, leaves out the rest, and escapes the four that end a text or an attribute", () => {
		fc.assert(
			fc.property(texts, (text) => {
				expect(escapeText(text)).toBe(longWay(text));
			}),
		);
	});
});
