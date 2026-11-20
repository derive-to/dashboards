import type { Doc, Picks, TileAnswer } from "@derive-to/dashboards-core";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Dashboard, type DashboardsClient, DashboardsProvider, FilterBar } from "../src/index";
import { doc, fakeClient, receipt } from "./fake";
import { CONTROLS } from "./filter-fixtures";

afterEach(cleanup);

// The dates a dashboard covers are said where a reader looks for them: in the date control. It
// said only the pick ("Last 30 days") or, with none, that each widget had its own; the dates
// themselves were a line of small print under the tabs.

const SPAN = "Aug 23 to Nov 20";
const bar = (picks: Picks, span?: string | null) =>
	render(
		<DashboardsProvider client={fakeClient([])} locale="en-US">
			<FilterBar
				controls={CONTROLS}
				picks={picks}
				onChange={() => {}}
				{...(span === undefined ? {} : { span })}
			/>
		</DashboardsProvider>,
	);

describe("the date control", () => {
	it("says the dates most tiles cover when nothing is picked", () => {
		bar({}, SPAN);
		expect(screen.getByRole("button", { name: `Change Created: ${SPAN}` }).textContent).toBe(SPAN);
	});

	it("says them beside a pick that names no dates of its own", () => {
		const { container } = bar({ range: { last: 7, unit: "day", includeCurrent: true } }, SPAN);
		const value = screen.getByRole("button", { name: `Change Created: Last 7 days, ${SPAN}` });
		expect(value.textContent).toBe(`Last 7 days${SPAN}`);
		expect(container.querySelector(".dd-fb-span")?.textContent).toBe(SPAN);
	});

	it("does not say them again beside a pick of dates", () => {
		const { container } = bar(
			{ range: { from: "2026-10-05", to: "2026-10-20" } },
			"Oct 5 to Oct 20",
		);
		expect(container.querySelector(".dd-fb-span")).toBeNull();
	});

	it("says neither while the tiles' answers are on their way: a pick alone, or with none a mark that it is waiting", () => {
		const picked = bar({ range: { last: 7, unit: "day", includeCurrent: true } }, null);
		expect(picked.container.querySelector(".dd-fb-span")).toBeNull();
		expect(screen.getByRole("button", { name: "Change Created: Last 7 days" })).toBeTruthy();
		picked.unmount();
		bar({}, null);
		expect(screen.getByRole("button", { name: "Change Created: …" }).textContent).toBe("…");
		expect(screen.queryByText("Each widget's own")).toBeNull();
	});

	it("says each widget has its own when the tiles share none", () => {
		bar({});
		expect(screen.getByRole("button", { name: "Change Created: Each widget's own" })).toBeTruthy();
	});
});

describe("a dashboard with a date control", () => {
	/** Two tiles answering for the same days. */
	const ranged = (widgetId: string): TileAnswer => ({
		widgetId,
		columns: [{ id: "m1", role: "measure", label: "Open", type: "int" }],
		rows: [[{ t: "int", v: "3" }]],
		status: "complete",
		receipt: {
			...receipt,
			range: { from: "2026-08-23T00:00:00Z", to: "2026-11-21T00:00:00Z" },
		},
	});
	const both: Doc = {
		...doc,
		tabs: [{ id: "main", title: "Overview", layout: (doc.tabs[0]?.layout ?? []).slice(0, 2) }],
	};
	const client: DashboardsClient = {
		...fakeClient([]),
		getDashboard: (id) =>
			Promise.resolve({ id, version: 0, document: both, can: { edit: false, manage: false } }),
		async *tiles() {
			await Promise.resolve();
			yield { i: 0, ok: true, result: ranged("open") };
			yield { i: 1, ok: true, result: ranged("byStatus") };
			yield { done: true };
		},
	};

	it("says its tiles' dates in the control, once, and not again under the tabs", async () => {
		const { container } = render(
			<DashboardsProvider client={client} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		expect(await screen.findByRole("button", { name: `Change Created: ${SPAN}` })).toBeTruthy();
		expect(container.querySelector(".dd-span-all")).toBeNull();
		expect(container.querySelector(".dd-tile-span")).toBeNull();
	});
});
