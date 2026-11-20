import type { DrillGroupedView } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { Bars } from "../src/drill/Bars";
import { Columns } from "../src/drill/Trend";
import { DashboardsProvider } from "../src/index";
import { fakeClient, receipt } from "./fake";

afterEach(cleanup);
it.each<[string, string, Pick<DrillGroupedView, "throughNow">]>([
	[receipt.computedAt, "so far", {}],
	["2026-11-10T23:45:00Z", "so far", { throughNow: true }],
	["2026-11-10T23:45:00Z", "part of the period", { throughNow: false }],
	["2026-11-03T00:00:00Z", "part of the period", {}],
])("opens on the completed month and names the partial period ending %s", (end, note, cutoff) => {
	const october = {
		label: "2026-10-01",
		from: "2026-10-01T00:00:00Z",
		to: "2026-11-01T00:00:00Z",
	};
	const november = {
		label: "2026-11-01",
		from: october.to,
		to: "2026-12-01T00:00:00Z",
		partial: "end" as const,
	};
	const view: DrillGroupedView = {
		by: "trend",
		...cutoff,
		grain: "month",
		offered: [],
		drill: { answer: "sealed" },
		answer: {
			columns: [
				{ id: "t", type: "time", role: "time", grain: "month", label: "Month" },
				{ id: "m1", role: "measure", type: "int", label: "Orders" },
			],
			rows: [
				[october.label, 131],
				[november.label, 16],
			],
			time: { grain: "month", buckets: [october, november] },
			receipt: { ...receipt, range: { from: october.from, to: end } },
			status: "complete",
		},
	};
	const { container } = render(
		<DashboardsProvider locale="en-US" client={fakeClient([])}>
			<Bars view={view} onOpen={() => {}} />
		</DashboardsProvider>,
	);
	expect(container.querySelector("figcaption")?.textContent).toMatch(/Oct.*131/u);
	fireEvent.focus(screen.getByRole("button", { name: new RegExp("Nov.*" + note, "u") }));
	expect(container.querySelector("figcaption")?.textContent).toMatch(
		new RegExp("Nov.*" + note + ".*16", "u"),
	);
});

it("lets a keyboard reader inspect a bucket with no drill target", () => {
	const { container } = render(
		<Columns
			bars={[
				{ bar: { name: "Oct", text: "131", width: 100, negative: false } },
				{ bar: { name: "Nov", text: "16", width: 12, negative: false, note: "so far" } },
			]}
			onOpen={() => {}}
		/>,
	);
	const mark = screen.getByRole("img", { name: /Nov.*so far.*16/u });
	const october = screen.getByRole("img", { name: /Oct/u });
	expect(october.tabIndex).toBe(0);
	expect(mark.tabIndex).toBe(-1);
	october.focus();
	fireEvent.keyDown(october, { key: "ArrowRight" });
	expect(document.activeElement).toBe(mark);
	expect(mark.tabIndex).toBe(0);
	expect(container.querySelector("figcaption")?.textContent).toMatch(/Nov.*16/u);
	fireEvent.keyDown(mark, { key: "Home" });
	expect(document.activeElement).toBe(october);
});
