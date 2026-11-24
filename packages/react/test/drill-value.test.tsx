import type { DrillSummary } from "@derive-to/dashboards-core";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { Value } from "../src/drill/Header";
import { ENGLISH_DRILL } from "../src/drill/words";
import { DashboardsProvider } from "../src/index";
import { fakeClient, receipt } from "./fake";

afterEach(cleanup);

it("dates a bucket's value by the bucket's own range, not the tile's", () => {
	const summary: DrillSummary = {
		can: {
			breakdown: { ok: true },
			trend: { ok: true },
			items: { ok: true },
			explanation: { ok: true },
		},
		semantics: "rows",
		offered: [],
		receipt,
		value: 104,
		range: { from: "2026-08-24T00:00:00Z", to: "2026-11-12T00:00:00Z" },
	};
	const period = { from: "2026-11-09T00:00:00Z", to: "2026-11-12T00:00:00Z" };
	render(
		<DashboardsProvider client={fakeClient([])}>
			<Value summary={summary} period={period} parent={undefined} onRefresh={() => {}} />
		</DashboardsProvider>,
	);
	expect(screen.getByText("Nov 9 to Nov 11")).toBeTruthy();
	expect(screen.queryByText(/Aug 24/u)).toBeNull();
});

it.each(["Accepted", "Declined"])(
	"names the selected count %s even when every source row is an offer shown",
	(label) => {
		const summary: DrillSummary = {
			can: {
				breakdown: { ok: true },
				trend: { ok: true },
				items: { ok: true },
				explanation: { ok: true },
			},
			semantics: "rows",
			offered: [],
			receipt,
			value: 697,
			itemCount: 697,
			counted: true,
			column: { id: "m2", role: "measure", type: "int", label },
			noun: { one: "offer shown", other: "offers shown" },
		};
		render(
			<DashboardsProvider client={fakeClient([])}>
				<Value summary={summary} parent={undefined} onRefresh={() => {}} />
			</DashboardsProvider>,
		);
		expect(screen.getByText(label)).toBeTruthy();
		expect(screen.queryByText(/offers shown/u)).toBeNull();
	},
);

// "Times picked" counts the rows where a reason was picked; the source's noun is every time one
// was offered. The share says what the whole is without naming it by either.
it.each([
	[1453, "3221", "45% of this chart's total of 3,221"],
	[0, "9007199254740993", "0% of this chart's total of 9,007,199,254,740,993"],
] as const)("writes the reported chart total for a group of %i", (part, total, expected) => {
	const summary: DrillSummary = {
		can: {
			breakdown: { ok: true },
			trend: { ok: true },
			items: { ok: true },
			explanation: { ok: true },
		},
		semantics: "rows",
		offered: [],
		receipt,
		value: part,
		itemCount: part,
		counted: true,
		share: { value: part / Number(total), of: "tile", total: { t: "int", v: total } },
		column: { id: "m1", role: "measure", type: "int", label: "Times picked" },
		noun: { one: "time it was offered", other: "times it was offered" },
	};
	render(
		<DashboardsProvider client={fakeClient([])}>
			<Value summary={summary} parent={undefined} onRefresh={() => {}} />
		</DashboardsProvider>,
	);
	expect(screen.getByText(expected)).toBeTruthy();
	expect(screen.queryByText(/offered/u)).toBeNull();
});

it("writes a change of one point as a point", () => {
	expect(ENGLISH_DRILL.changePoints("+1")).toBe("+1 pt");
	expect(ENGLISH_DRILL.changePoints("\u22121")).toBe("\u22121 pt");
	expect(ENGLISH_DRILL.changePoints("+1.6")).toBe("+1.6 pts");
	expect(ENGLISH_DRILL.changePoints("0")).toBe("0 pts");
});

/** A summary of an amount in dollars. */
const amountOf = (v: string): DrillSummary => ({
	can: {
		breakdown: { ok: true },
		trend: { ok: true },
		items: { ok: true },
		explanation: { ok: false, code: "NOT_FORMULA", reason: "" },
	},
	semantics: "rows",
	offered: [],
	receipt,
	value: { t: "decimal", v },
	itemCount: 1750,
	column: { id: "m1", role: "measure", type: "decimal", unit: "USD", label: "Boosted revenue" },
});

// A drill's large number is a headline, as the tile's it was opened from is: an amount of a
// thousand or more in whole units, with the amount in full a pointer away. The tile read
// $1,487,340 and the panel beside it $96,546.07.
it.each([
	["96546.07", "$96,546", "$96,546.07"],
	["446.57", "$446.57", null],
])("writes the amount %s as a headline, %s", (v, headline, full) => {
	render(
		<DashboardsProvider client={fakeClient([])} locale="en-US">
			<Value summary={amountOf(v)} parent={undefined} onRefresh={() => {}} />
		</DashboardsProvider>,
	);
	const strong = screen.getByText(headline);
	expect(strong.tagName).toBe("STRONG");
	expect(strong.getAttribute("title")).toBe(full);
});

// A rate's headline keeps a tenth of a point, which says more than a cell's whole percent
// does: it is its own value in full. The panel read "24.6%" and, a pointer away, "25%".
it("gives a rate's headline no coarser value in full", () => {
	const rate: DrillSummary = {
		...amountOf("0"),
		value: 0.2462,
		column: {
			id: "m1",
			role: "measure",
			type: "float",
			format: "percent",
			fraction: true,
			label: "Acceptance rate",
		},
	};
	render(
		<DashboardsProvider client={fakeClient([])} locale="en-US">
			<Value summary={rate} parent={undefined} onRefresh={() => {}} />
		</DashboardsProvider>,
	);
	const strong = screen.getByText("24.6%");
	expect(strong.getAttribute("title")).toBeNull();
	expect(screen.queryByText("25%")).toBeNull();
});

// The value the viewer clicked is written as the value beside it is: the panel says a value
// moved only when it did. It read "24.6% now, 25% when the chart loaded" of a rate that had not.
it("does not say a rate moved when it is the rate that was clicked", () => {
	const rate: DrillSummary = {
		...amountOf("0"),
		value: 0.2462,
		clicked: 0.2462,
		column: {
			id: "m1",
			role: "measure",
			type: "float",
			format: "percent",
			fraction: true,
			label: "Acceptance rate",
		},
	};
	render(
		<DashboardsProvider client={fakeClient([])} locale="en-US">
			<Value summary={rate} parent={undefined} onRefresh={() => {}} />
		</DashboardsProvider>,
	);
	expect(screen.queryByText(/when the chart loaded/u)).toBeNull();
	cleanup();
	render(
		<DashboardsProvider client={fakeClient([])} locale="en-US">
			<Value summary={{ ...rate, clicked: 0.2512 }} parent={undefined} onRefresh={() => {}} />
		</DashboardsProvider>,
	);
	expect(screen.getByText(/24\.6% now, 25\.1% when the chart loaded/u)).toBeTruthy();
});
