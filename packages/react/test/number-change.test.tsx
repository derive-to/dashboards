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

const said = (
	column: ResultColumn,
	now: ResultCell,
	before: Before,
	asked: { changePlaces?: number; percentPlaces?: number } = {},
) => {
	const { changePlaces, ...host } = asked;
	const display = changePlaces === undefined ? {} : { display: { changePlaces } };
	const { container } = render(
		<NumberTile
			answer={answer(column, now, before)}
			widget={{ kind: "number", title: column.label, queries: {}, ...display }}
			{...host}
			locale="en-US"
			messages={ENGLISH}
		/>,
	);
	const line = container.querySelector(".dd-number-before");
	return { text: line?.textContent, moved: line?.querySelector<HTMLElement>(".dd-number-moved") };
};

describe("the change against the period before", () => {
	it("is written to the places asked for, on the tile or by the host", () => {
		const amount = (asked: { changePlaces?: number; percentPlaces?: number }) =>
			said(REVENUE, decimal("3651"), { was: decimal("3189") }, asked).text;
		expect(amount({ percentPlaces: 1 })).toBe("↑ up 14.5% from 3,189");
		expect(amount({ changePlaces: 2 })).toBe("↑ up 14.49% from 3,189");
		expect(amount({ changePlaces: 0, percentPlaces: 1 })).toBe("↑ up 14% from 3,189");
		// A rate moves in points, and a move under the places asked for is never none.
		const rate = (now: number, was: number, changePlaces: number) =>
			said(RATE, now, { was }, { changePlaces }).text;
		expect(rate(0.5, 0.48, 2)).toBe("↑ up 2.00 pts from 48%");
		expect(rate(0.503, 0.5, 0)).toBe("↑ up less than 1 pt from 50%");
	});

	it("says which way, by what share of where it was, and from what", () => {
		const { text, moved } = said(REVENUE, decimal("3651"), { was: decimal("3189") });
		expect(text).toBe("↑ up 14.49% from 3,189");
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
		expect(container.querySelector(".dd-number-whole")?.textContent).toBe("24.62%");
		expect(container.querySelector(".dd-number-before")?.textContent).toBe(
			"↓ down 0.5 pts from 25.12%",
		);
	});

	it("writes what a large amount was in whole units, as its headline is", () => {
		const { text } = said(REVENUE, decimal("1487340.03"), { was: decimal("1300000.55") });
		expect(text).toBe("↑ up 14.41% from 1,300,001");
	});

	it("says the amount where a share says nothing: from nothing, or too small a share to write", () => {
		expect(said(REVENUE, decimal("17"), { was: decimal("0") }).text).toBe("↑ up 17 from none");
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
		expect(text).toBe("↑ up 14.49% from 3,189 in the 13 weeks before");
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

	it("does not name a period longer than the answer's own as the one just before it", () => {
		// Three days of slack, which a month needs, called four days "the 4 days before" a single day.
		const day = { from: "2026-11-20T00:00:00Z", to: "2026-11-21T00:00:00Z" };
		const four = { from: "2026-11-16T00:00:00Z", to: "2026-11-20T00:00:00Z" };
		expect(said(REVENUE, decimal("11"), { was: decimal("10"), range: four, own: day }).text).toBe(
			"↑ up 10% from 10",
		);
		cleanup();
		const week = { from: "2026-11-14T00:00:00Z", to: "2026-11-21T00:00:00Z" };
		const ten = { from: "2026-11-04T00:00:00Z", to: "2026-11-14T00:00:00Z" };
		expect(said(REVENUE, decimal("11"), { was: decimal("10"), range: ten, own: week }).text).toBe(
			"↑ up 10% from 10",
		);
	});

	it("names the day before a day the clocks made an hour longer, and the month before a longer month", () => {
		// New York's 1 November 2026 is 25 hours long.
		const long = { from: "2026-11-01T04:00:00Z", to: "2026-11-02T05:00:00Z" };
		const eve = { from: "2026-10-31T04:00:00Z", to: "2026-11-01T04:00:00Z" };
		expect(said(REVENUE, decimal("11"), { was: decimal("10"), range: eve, own: long }).text).toBe(
			"↑ up 10% from 10 the day before",
		);
		cleanup();
		// March is three days longer than the February before it.
		const march = { from: "2026-03-01T00:00:00Z", to: "2026-04-01T00:00:00Z" };
		const february = { from: "2026-02-01T00:00:00Z", to: "2026-03-01T00:00:00Z" };
		expect(
			said(REVENUE, decimal("11"), { was: decimal("10"), range: february, own: march }).text,
		).toBe("↑ up 10% from 10 in the 4 weeks before");
	});

	it("lets the period before end short of the answer's start only as far as the answer is short of whole days", () => {
		// A week that is over, against a period that stops half a day before it starts, was
		// called "the 7 days before": only an answer that runs to now is read that way.
		const week = { from: "2026-11-08T00:00:00Z", to: "2026-11-15T00:00:00Z" };
		const short = { from: "2026-11-01T00:00:00Z", to: "2026-11-07T12:00:00Z" };
		expect(said(REVENUE, decimal("11"), { was: decimal("10"), range: short, own: week }).text).toBe(
			"↑ up 10% from 10",
		);
		cleanup();
		// Today up to two in the afternoon, against yesterday up to two in the afternoon.
		const today = { from: "2026-11-20T00:00:00Z", to: "2026-11-20T14:00:00Z" };
		const yesterday = { from: "2026-11-19T00:00:00Z", to: "2026-11-19T14:00:00Z" };
		expect(
			said(REVENUE, decimal("11"), { was: decimal("10"), range: yesterday, own: today }).text,
		).toBe("↑ up 10% from 10 the day before");
	});

	it("lets only a month differ from the month before it: a quarter a day longer than the last is not named", () => {
		// November to January is 92 days, August to October 91: three days of slack at every
		// length from four weeks up called the shorter one "the 13 weeks before".
		const own = { from: "2026-11-01T00:00:00Z", to: "2027-02-01T00:00:00Z" };
		const before = { from: "2026-08-02T00:00:00Z", to: "2026-11-01T00:00:00Z" };
		expect(said(REVENUE, decimal("11"), { was: decimal("10"), range: before, own }).text).toBe(
			"↑ up 10% from 10",
		);
		cleanup();
		// Sixty days against the sixty-three that end where they start.
		const sixty = { from: "2026-09-22T00:00:00Z", to: "2026-11-21T00:00:00Z" };
		const longer = { from: "2026-07-21T00:00:00Z", to: "2026-09-22T00:00:00Z" };
		expect(
			said(REVENUE, decimal("11"), { was: decimal("10"), range: longer, own: sixty }).text,
		).toBe("↑ up 10% from 10");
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
		["a thousandth of a point", 0.42001, 0.42, "↑ up less than 0.01 pts from 42%"],
		["a ten-millionth of a point", 0.440000001, 0.44, "↑ up less than 0.01 pts from 44%"],
		["a twentieth", 0.4205, 0.42, "↑ up 0.05 pts from 42%"],
	])(
		"writes a rate's move of %s to the figures a reader takes in, never as 0 pts and never as 1E−7 pts",
		(_what, now, was, text) => {
			expect(said(RATE, now, { was }).text).toBe(text);
		},
	);

	it("writes a rate's exact change in points too, not as a percent of a percent", () => {
		const { moved } = said(RATE, 0.442, { was: 0.42 });
		expect(moved?.getAttribute("title")).toBe("+2.2 pts");
	});

	it.each([
		["past a tenth, to a hundredth", 0.4427, 0.42, "↑ up 2.27 pts from 42%", "+2.27 pts"],
		[
			"too small to write",
			0.42001,
			0.42,
			"↑ up less than 0.01 pts from 42%",
			"+less than 0.01 pts",
		],
		[
			"a ten-millionth",
			0.440000001,
			0.44,
			"↑ up less than 0.01 pts from 44%",
			"+less than 0.01 pts",
		],
	])(
		"writes a rate's change, %s, to at most two decimal places in its title",
		(_what, now, was, text, title) => {
			const line = said(RATE, now, { was });
			expect(line.text).toBe(text);
			expect(line.moved?.getAttribute("title")).toBe(title);
		},
	);

	it.each([
		[
			"an exact amount's every digit",
			REVENUE,
			decimal("2.23456789"),
			decimal("1.00000000"),
			"+1.23456789",
		],
		[
			"money with its cents",
			{ ...REVENUE, unit: "USD" },
			decimal("125000.50"),
			decimal("98000"),
			"+$27,000.50",
		],
		[
			"whole money without them",
			{ ...REVENUE, unit: "USD" },
			decimal("125000.00"),
			decimal("98000"),
			"+$27,000",
		],
		[
			"a currency average to cents",
			{ ...REVENUE, type: "float", unit: "USD" },
			110.0998161101873,
			110,
			"+$0.10",
		],
		[
			"a sub-cent price change",
			{ ...REVENUE, unit: "USD" },
			decimal("1.004"),
			decimal("1"),
			"+less than $0.01",
		],
		[
			"half a cent rounds to one cent",
			{ ...REVENUE, unit: "USD" },
			decimal("1.005"),
			decimal("1"),
			"+$0.01",
		],
		["a float's own figures", { ...REVENUE, type: "float" }, 12.3456, 10, "+2.3456"],
		["a rate's points past the tenth", RATE, 0.442345, 0.42, "+2.23 pts"],
	] as const)(
		"writes the change in the column's units and precision in its title: %s",
		(_what, column, now, was, title) => {
			expect(said(column, now, { was }).moved?.getAttribute("title")).toBe(title);
		},
	);

	it("reads a number a driver sent as text as the headline does: its change is not lost", () => {
		const line = said(REVENUE, "120", { was: "90" });
		expect(line.text).toBe("↑ up 33.33% from 90");
		expect(line.moved?.getAttribute("title")).toBe("+30");
	});

	it.each([
		["a sum of floats", 0.30000000000000004, 0.1, "+0.2"],
		["a product of floats", 2.675 * 3, 8, "+0.025"],
		// The least a float holds: by its power of ten, where every digit would be 323 zeros.
		["the smallest floats", 1e-323, 5e-324, "+5E−324"],
	])(
		"writes a float's change as it is to the twelve figures a float keeps, never its noise: %s",
		(_what, now, was, title) => {
			const average: ResultColumn = { id: "m1", role: "measure", label: "Average", type: "float" };
			expect(said(average, now, { was }).moved?.getAttribute("title")).toBe(title);
		},
	);

	it("says only what a rate was where its move is past what a float holds: never an infinite percent", () => {
		// A decimal rate of 1 and 310 zeros is valid exact text, and no float.
		const vast = decimal(`1${"0".repeat(310)}`);
		const line = said({ ...RATE, type: "decimal" }, vast, { was: decimal("0") });
		expect(line.text).toBe("Before: 0%");
		expect(line.moved).toBeNull();
	});

	it("holds a column of floats to a float's figures though its values are whole numbers", () => {
		const average: ResultColumn = { id: "m1", role: "measure", label: "Average", type: "float" };
		// They differ at the thirteenth figure, which a float column does not keep.
		expect(said(average, 1_000_000_000_001, { was: 1_000_000_000_000 }).text).toBe(
			"No change from 1,000,000,000,000",
		);
		cleanup();
		// A count is exact however large: the same two numbers moved by one.
		const count: ResultColumn = { id: "m1", role: "measure", label: "Count", type: "int" };
		expect(said(count, 1_000_000_000_001, { was: 1_000_000_000_000 }).text).toMatch(
			/^↑ up 1 from /u,
		);
	});

	it("rounds a rate's move by its written digits, whatever the rate it moved from", () => {
		// Half a tenth of a point is written as that: as floats, 0.9005 less 0.9 falls just under it.
		expect(said(RATE, 0.9005, { was: 0.9 }).text).toBe("↑ up 0.05 pts from 90%");
		cleanup();
		expect(said(RATE, 0.4205, { was: 0.42 }).text).toBe("↑ up 0.05 pts from 42%");
	});

	it("writes what the number was as the headline is written, so the two read on one scale", () => {
		// A headline is written in whole units from a thousand up: with what it was written to
		// the cent under it, "$27,001" stood over "from $26,999.99", which does not add up.
		const money = { ...REVENUE, unit: "USD" };
		const line = said(money, decimal("27000.50"), { was: decimal("26999.99") });
		expect(line.text).toBe("↑ up $0.51 from $27,000");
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

	it("says the amount where the share is a hundredfold or more, which no reader takes in as a percent", () => {
		// 9,900% is still a share a reader can hold; from there on the amount says more.
		expect(said(REVENUE, decimal("100"), { was: decimal("1") }).text).toBe("↑ up 9,900% from 1");
		cleanup();
		expect(said(REVENUE, decimal("101"), { was: decimal("1") }).text).toBe("↑ up 100 from 1");
		cleanup();
		const average: ResultColumn = { id: "m1", role: "measure", label: "Average", type: "float" };
		// A move from next to nothing was written as a percent of 300 digits.
		const line = said(average, 1, { was: 1e-300 });
		expect(line.text).toMatch(/^↑ up 1 from /u);
		expect(line.text).not.toContain("%");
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
		expect(line?.textContent).toBe("↑ up gegenüber 3,189: 14.49%");
		// The size is still the part set apart, wherever the sentence puts it.
		expect(line?.querySelector(".dd-number-moved")?.textContent).toBe("14.49%");
	});

	it("set the size apart, not its figures inside what the number moved from", () => {
		// From −17 to nothing moved by 17: the sentence says "−17" first, which holds "17" too.
		const messages = {
			...ENGLISH,
			changeSeen: (m: { size: string; was: string }) => `gegenüber ${m.was}: ${m.size}`,
		};
		const { container } = render(
			<NumberTile
				answer={answer(REVENUE, decimal("0"), { was: decimal("-17") })}
				widget={{ kind: "number", title: "Revenue", queries: {} }}
				locale="en-US"
				messages={messages}
			/>,
		);
		const line = container.querySelector(".dd-number-before");
		expect(line?.textContent).toBe("↑ up gegenüber −17: 17");
		const moved = line?.querySelector(".dd-number-moved");
		expect(moved?.textContent).toBe("17");
		expect(moved?.previousSibling?.textContent).toBe("gegenüber −17: ");
	});

	it("writes the period before in the headline's places, so the two read as one kind of number", () => {
		// "1,981" over "from 1,732.31" read as two ways of writing: what it was is whole when the
		// headline is, whatever its own size.
		const { text, moved } = said(REVENUE, decimal("1980.84"), { was: decimal("932.31") });
		expect(text).toBe("↑ up 112.47% from 932");
		expect(moved?.title).toBe("+1,048.53");
	});

	it("writes a change too large for a share as an amount in the headline's places", () => {
		const { text } = said(REVENUE, decimal("250000.40"), { was: decimal("12.10") });
		expect(text).toBe("↑ up 249,988 from 12");
	});

	it("writes a duration's change in the unit of the value it stands beside", () => {
		const day = 86_400_000_000;
		const median: ResultColumn = {
			id: "m1",
			role: "measure",
			label: "Median",
			type: "float",
			format: "duration",
			unit: "microsecond",
		};
		// A share says how far it moved; what it was is a length of time as the headline is.
		expect(said(median, 4.8 * day, { was: 4 * day }).text).toBe("↑ up 20% from 4d");
		cleanup();
		// From next to nothing, the amount says it, in days as the headline is: never "+115 hr".
		expect(said(median, 4.8 * day, { was: 0.001 * day }).text).toBe("↑ up 4.8 days from 1m 26s");
	});
});
