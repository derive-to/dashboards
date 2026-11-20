import type { DrillSummary } from "@derive-to/dashboards-core";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { Value } from "../src/drill/Header";
import { DashboardsProvider } from "../src/index";
import { fakeClient, receipt } from "./fake";

afterEach(cleanup);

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
