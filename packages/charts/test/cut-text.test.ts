import { describe, expect, it } from "vitest";
import { fitOrNone, fitText, tableMeasure } from "../src/text/measure";
import { TEXT } from "../src/theme";

// A name cut to a width ends in an ellipsis where its reader stops reading it. A name read
// right to left, set in a picture read left to right, would have its ellipsis put at the far
// right, where the name begins: a right-to-left mark after the ellipsis keeps it with the
// letters it follows. The mark has no width.

const MARK = "‏";
const cut = (text: string, width: number) => fitText(text, width, TEXT.tick, tableMeasure);

describe("a name cut to a width", () => {
	it("ends in an ellipsis after the letters it keeps", () => {
		expect(cut("Enterprise plus", 50)).toMatch(/^Ent\S*…$/u);
		expect(cut("Enterprise plus", 500)).toBe("Enterprise plus");
	});

	it.each([
		["Arabic", "المملكة العربية السعودية"],
		["Hebrew", "הממלכה המאוחדת של בריטניה"],
	])("keeps the ellipsis on the side a name in %s is read to", (_script, name) => {
		const shown = cut(name, 60);
		expect(shown.endsWith(`…${MARK}`)).toBe(true);
		expect(name.startsWith(shown.slice(0, -2))).toBe(true);
	});

	it("marks by the last letter kept: digits and spaces after it change nothing", () => {
		expect(cut("עברית 2024 ועוד מילים ארוכות", 62).endsWith(`…${MARK}`)).toBe(true);
		expect(cut("Plan עברית", 40).endsWith(MARK)).toBe(false);
	});

	it("gives the mark no width, so a marked name fits where the same letters fit", () => {
		expect(tableMeasure(`…${MARK}`, TEXT.tick)).toBe(tableMeasure("…", TEXT.tick));
		const name = "المملكة العربية السعودية";
		const kept = fitOrNone(name, { width: 60, font: TEXT.tick, measure: tableMeasure });
		expect(kept).toBe(cut(name, 60));
	});
});
