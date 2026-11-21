import type { DrillSummary } from "@derive-to/dashboards-core";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { Value } from "../src/drill/Header";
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
