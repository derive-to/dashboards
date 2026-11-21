import type { ResultCell, ResultColumn, TileAnswer } from "@derive-to/dashboards-core";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ENGLISH, NumberTile } from "../src/index";
import { receipt } from "./fake";

afterEach(cleanup);

// Under a headline number, how it moved against the period before, as a reader takes it in at
// a glance: which way (an arrow, never a colour alone), by how much against where it was (a
// percent for an amount, points for a rate), from what, and over which period. The change as
// an amount stays exact, a pointer away.

const REVENUE: ResultColumn = { id: "m1", role: "measure", label: "Revenue", type: "decimal" };
const RATE: ResultColumn = {
	id: "m1",
	role: "measure",
	label: "Save rate",
	type: "float",
	format: "percent",
	fraction: true,
};
const decimal = (v: string): ResultCell => ({ t: "decimal", v });

type Range = { from: string; to: string };
type Before = { was: ResultCell; range?: Range; own?: Range };

/** The 91 days to 21 November: the answer's own period unless a case says another. */
const QUARTER: Range = { from: "2026-08-22T00:00:00Z", to: "2026-11-21T00:00:00Z" };

/** A number tile answer over a period (the 91 days to 21 November), with the period before. */
const answer = (column: ResultColumn, now: ResultCell, before: Before) =>
	({
		columns: [column],
		rows: [[now]],
		receipt: { ...receipt, range: before.own ?? QUARTER },
		compare: {
			rows: [[before.was]],
			...(before.range === undefined ? {} : { range: before.range }),
		},
	}) as unknown as TileAnswer;

const said = (column: ResultColumn, now: ResultCell, before: Before) => {
	const { container } = render(
		<NumberTile
			answer={answer(column, now, before)}
			widget={{ kind: "number", title: column.label, queries: {} }}
			locale="en-US"
			messages={ENGLISH}
		/>,
	);
	const line = container.querySelector(".dd-number-before");
	return { text: line?.textContent, moved: line?.querySelector<HTMLElement>(".dd-number-moved") };
};

describe("the change against the period before", () => {
	it("says which way, by what share of where it was, and from what", () => {
		const { text, moved } = said(REVENUE, decimal("3651"), { was: decimal("3189") });
		expect(text).toBe("↑ up 14% from 3,189");
		expect(moved?.dataset["way"]).toBe("up");
		// The change as an amount, exact, a pointer away.
		expect(moved?.getAttribute("title")).toBe("+462");
	});

	it("says a fall with a down arrow", () => {
		const { text, moved } = said(REVENUE, decimal("10.25"), { was: decimal("12.5") });
		expect(text).toBe("↓ down 18% from 12.5");
		expect(moved?.dataset["way"]).toBe("down");
		expect(moved?.getAttribute("title")).toBe("−2.25");
	});

	it("says a rate's change in points, never as a percent of a percent", () => {
		const { text } = said(RATE, 0.44, { was: 0.418 });
		expect(text).toBe("↑ up 2.2 pts from 41.8%");
	});

	it("writes what a rate was as the headline writes the rate, so a change under a point is seen in both", () => {
		// Written whole, this read "25%" over "down 0.5 pts from 25%".
		const { container } = render(
			<NumberTile
				answer={answer(RATE, 0.2462, { was: 0.2512 })}
				widget={{ kind: "number", title: "Acceptance rate", queries: {} }}
				locale="en-US"
				messages={ENGLISH}
			/>,
		);
		expect(container.querySelector(".dd-number-whole")?.textContent).toBe("24.6%");
		expect(container.querySelector(".dd-number-before")?.textContent).toBe(
			"↓ down 0.5 pts from 25.1%",
		);
	});

	it("writes what a large amount was in whole units, as its headline is", () => {
		const { text } = said(REVENUE, decimal("1487340.03"), { was: decimal("1300000.55") });
		expect(text).toBe("↑ up 14% from 1,300,001");
	});

	it("says the amount where a share says nothing: from nothing, or too small a share to write", () => {
		expect(said(REVENUE, decimal("17"), { was: decimal("0") }).text).toBe("↑ up 17 from 0");
		cleanup();
		// Exact for amounts past what a float holds: it moved by 1, which is no percent to speak of.
		const huge = said(REVENUE, decimal("9007199254740993.00"), {
			was: decimal("9007199254740992.00"),
		});
		expect(huge.text).toMatch(/^↑ up 1(\.00)? from 9,007,199,254,740,992/u);
	});

	it("says No change when exact amounts are equal", () => {
		expect(said(REVENUE, decimal("12.50"), { was: decimal("12.5") }).text).toBe(
			"No change from 12.5",
		);
	});

	it("names the period before by its length, when it is the one just before", () => {
		const before = { from: "2026-05-23T00:00:00Z", to: "2026-08-22T00:00:00Z" };
		const { text } = said(REVENUE, decimal("3651"), { was: decimal("3189"), range: before });
		expect(text).toBe("↑ up 14% from 3,189 in the 13 weeks before");
	});

	it("names it too when the answer runs to now and the period before stops at the same point in its own days", () => {
		// 90 days to now, against the 90 days before read to the same hour: it ends a few hours
		// short of where the answer starts, and is still the period just before.
		const own = { from: "2026-08-23T04:00:00Z", to: "2026-11-21T02:09:00Z" };
		const before = { from: "2026-05-25T04:00:00Z", to: "2026-08-23T01:09:00Z" };
		const { text } = said(REVENUE, decimal("11"), { was: decimal("10"), range: before, own });
		expect(text).toBe("↑ up 10% from 10 in the 90 days before");
	});

	it("names it in days when it is not whole weeks, and not at all when it is not the period just before", () => {
		const own = { from: "2026-10-22T00:00:00Z", to: "2026-11-21T00:00:00Z" };
		const month = { from: "2026-09-22T00:00:00Z", to: "2026-10-22T00:00:00Z" };
		expect(said(REVENUE, decimal("11"), { was: decimal("10"), range: month, own }).text).toBe(
			"↑ up 10% from 10 in the 30 days before",
		);
		cleanup();
		const lastYear = { from: "2025-08-22T00:00:00Z", to: "2025-11-21T00:00:00Z" };
		expect(said(REVENUE, decimal("11"), { was: decimal("10"), range: lastYear }).text).toBe(
			"↑ up 10% from 10",
		);
	});

	it("does not name a period that is not the one just before: one shorter than the answer's, or one that ends well before it starts", () => {
		// A week read against one day two weeks back was called "the 7 days before".
		const own = { from: "2026-11-01T00:00:00Z", to: "2026-11-08T00:00:00Z" };
		const oneDay = { from: "2026-10-25T00:00:00Z", to: "2026-10-26T00:00:00Z" };
		expect(said(REVENUE, decimal("11"), { was: decimal("10"), range: oneDay, own }).text).toBe(
			"↑ up 10% from 10",
		);
		cleanup();
		// As long as the answer, but it ends two days before the answer starts.
		const apart = { from: "2026-10-23T00:00:00Z", to: "2026-10-30T00:00:00Z" };
		expect(said(REVENUE, decimal("11"), { was: decimal("10"), range: apart, own }).text).toBe(
			"↑ up 10% from 10",
		);
	});

	it("names a year as a year", () => {
		const own = { from: "2026-01-01T00:00:00Z", to: "2027-01-01T00:00:00Z" };
		const before = { from: "2025-01-01T00:00:00Z", to: "2026-01-01T00:00:00Z" };
		expect(said(REVENUE, decimal("11"), { was: decimal("10"), range: before, own }).text).toBe(
			"↑ up 10% from 10 in the year before",
		);
	});
});

describe("a change too small, or of values that are no numbers", () => {
	it.each([
		["a hundredth of a point", 0.4201, 0.42, "↑ up 0.01 pts from 42%"],
		["four hundredths down", 0.4196, 0.42, "↓ down 0.04 pts from 42%"],
		["a thousandth of a point", 0.42001, 0.42, "↑ up 0.001 pts from 42%"],
		["a twentieth, the least written to a tenth", 0.4205, 0.42, "↑ up 0.1 pts from 42%"],
	])(
		"writes a rate's move of %s to the figures that show it, never as 0 pts",
		(_what, now, was, text) => {
			expect(said(RATE, now, { was }).text).toBe(text);
		},
	);

	it("writes a rate's exact change in points too, not as a percent of a percent", () => {
		const { moved } = said(RATE, 0.442, { was: 0.42 });
		expect(moved?.getAttribute("title")).toBe("+2.2 pts");
	});

	it("says No change for two floats that differ only past their twelfth figure: one number, written twice", () => {
		const average: ResultColumn = { id: "m1", role: "measure", label: "Average", type: "float" };
		expect(said(average, 0.30000000000000004, { was: 0.3 }).text).toBe("No change from 0.3");
	});

	it.each([
		["not a number now", Number.NaN, 5, "Before: 5"],
		["without end now", Number.POSITIVE_INFINITY, 5, "Before: 5"],
		["a move no float holds", Number.MAX_VALUE, -Number.MAX_VALUE, /^Before: /u],
	])("says only what it was for a value that is %s: no arrow, no way", (_what, now, was, text) => {
		const average: ResultColumn = { id: "m1", role: "measure", label: "Average", type: "float" };
		const line = said(average, now, { was });
		expect(line.text).toMatch(text);
		expect(line.moved).toBeNull();
	});

	it("draws no line when what it was is no number", () => {
		const average: ResultColumn = { id: "m1", role: "measure", label: "Average", type: "float" };
		expect(said(average, 5, { was: Number.NaN }).text).toBeUndefined();
	});

	it("says the amount where the share is past what a number holds", () => {
		const average: ResultColumn = { id: "m1", role: "measure", label: "Average", type: "float" };
		expect(said(average, 1, { was: Number.MIN_VALUE }).text).toMatch(/^↑ up 1 from /u);
	});
});

/** Which way a number went, in a language that says it after what it went from. */
const WENT = { up: "gestiegen", down: "gefallen" } as const;

describe("the change line's words", () => {
	it("are whole sentences a translator can reorder: the size need not come first", () => {
		const messages = {
			...ENGLISH,
			changeSeen: (m: { size: string; was: string }) => `gegenüber ${m.was}: ${m.size}`,
			changeSaid: (m: { way: "up" | "down"; size: string; was: string }) =>
				`gegenüber ${m.was} ${WENT[m.way]} um ${m.size}`,
		};
		const { container } = render(
			<NumberTile
				answer={answer(REVENUE, decimal("3651"), { was: decimal("3189") })}
				widget={{ kind: "number", title: "Revenue", queries: {} }}
				locale="en-US"
				messages={messages}
			/>,
		);
		const line = container.querySelector(".dd-number-before");
		expect(line?.textContent).toBe("↑ up gegenüber 3,189: 14%");
		// The size is still the part set apart, wherever the sentence puts it.
		expect(line?.querySelector(".dd-number-moved")?.textContent).toBe("14%");
	});
});
