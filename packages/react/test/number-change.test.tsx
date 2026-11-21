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
});
