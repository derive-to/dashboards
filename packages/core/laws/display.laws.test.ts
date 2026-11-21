import { describe, expect, it } from "vitest";
import { DISPLAY_HELP, displayIssues } from "../src/document/display";
import { DISPLAY_OPTIONS, type DisplayKind, displayOf } from "../src/index";

/**
 * A widget's display options are typed by its kind. Two readers must agree on what "of its
 * type" means: the check that refuses an edit, and the reader a renderer trusts. The law, on
 * every option of every kind and a small world of values: an option the check accepts is read
 * as it was written, and of one it names the reader keeps only a part the check accepts.
 * Options the kind does not know pass through the check and are never read.
 */
const VALUES: readonly unknown[] = [
	true,
	false,
	"red",
	"",
	3,
	null,
	["a", "b"],
	["a", 2],
	[],
	{ a: "red" },
	{ a: 1 },
	{},
];

const KINDS = Object.keys(DISPLAY_OPTIONS) as DisplayKind[];
const options = (kind: DisplayKind) => Object.keys(DISPLAY_OPTIONS[kind]);

describe("a widget's display options", () => {
	it("are read whole where the check accepts them; where it does not, what is read passes the check", () => {
		const cases = KINDS.flatMap((kind) =>
			options(kind).flatMap((option) => VALUES.map((value) => ({ kind, option, value }))),
		);
		for (const { kind, option, value } of cases) {
			const display = { [option]: value };
			const named = [...new Set(displayIssues(kind, display).map((issue) => issue.path[0]))];
			const accepted = named.length === 0;
			const read = displayOf(kind, display);
			// Every reported path starts at the option it refuses, including errors inside a group map.
			expect(named).toEqual(accepted ? [] : [option]);
			// Accepted, it is read as written. Refused, the reader keeps only a part the check accepts.
			expect(accepted ? read : {}).toEqual(accepted ? display : {});
			expect(displayIssues(kind, read)).toEqual([]);
		}
	});

	it("take one wrong option out and keep every right one beside it", () => {
		const display = { colors: { Done: "#0a0" }, empty: 7, keepDateRange: true };
		expect(displayIssues("line", display).map((i) => i.path)).toEqual([["empty"]]);
		expect(displayOf("line", display)).toEqual({ colors: { Done: "#0a0" }, keepDateRange: true });
	});

	it("keep the colours that are text when one is not", () => {
		const display = { colors: { Done: "#0a0", Failed: 3, Late: "" } };
		expect(displayIssues("bar", display).map((i) => i.path)).toEqual([["colors"]]);
		expect(displayOf("bar", display)).toEqual({ colors: { Done: "#0a0", Late: "" } });
	});

	it("leave an option the kind does not know alone: not refused, not read", () => {
		for (const kind of KINDS) {
			for (const value of VALUES) {
				expect(displayIssues(kind, { ours: value })).toEqual([]);
				expect(displayOf(kind, { ours: value })).toEqual({});
			}
		}
	});

	it("are not checked for a kind the library does not draw: a host's renderer owns its options", () => {
		for (const value of VALUES) expect(displayIssues("gauge", { colors: value })).toEqual([]);
	});

	it("each say what they do, for the builder and for an agent", () => {
		for (const kind of KINDS)
			for (const option of options(kind)) expect(DISPLAY_HELP[option]).toMatch(/\w{3,}/u);
	});
});
