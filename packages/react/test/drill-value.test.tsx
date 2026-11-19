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
