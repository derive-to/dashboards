import type { Doc, Picks, TileAnswer } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	type Components,
	Dashboard,
	type DashboardsClient,
	DashboardsProvider,
	FilterBar,
	type FilterBarProps,
	useSaysDates,
} from "../src/index";
import { doc, fakeClient, receipt } from "./fake";
import { CONTROLS, phone } from "./filter-fixtures";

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
		expect(
			screen.getByRole("button", { name: `Change Created: showing ${SPAN}` }).textContent,
		).toBe(SPAN);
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

	it("says it is waiting while the tiles' answers are on their way: a mark to the eye, a word to the ear", () => {
		const picked = bar({ range: { last: 7, unit: "day", includeCurrent: true } }, null);
		// Beside a pick that names no dates, where the dates will be.
		expect(picked.container.querySelector(".dd-fb-span")?.textContent).toBe("…");
		expect(
			screen.getByRole("button", { name: "Change Created: Last 7 days, loading dates" }),
		).toBeTruthy();
		picked.unmount();
		bar({}, null);
		expect(screen.getByRole("button", { name: "Change Created: loading dates" }).textContent).toBe(
			"…",
		);
		expect(screen.queryByText("Each widget's own")).toBeNull();
	});

	it("says each widget has its own when the tiles share none", () => {
		bar({});
		expect(screen.getByRole("button", { name: "Change Created: Each widget's own" })).toBeTruthy();
	});
});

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
const datedClient = (): DashboardsClient => ({
	...fakeClient([]),
	getDashboard: (id) =>
		Promise.resolve({ id, version: 0, document: both, can: { edit: false, manage: false } }),
	async *tiles() {
		await Promise.resolve();
		yield { i: 0, ok: true, result: ranged("open") };
		yield { i: 1, ok: true, result: ranged("byStatus") };
		yield { done: true };
	},
});

describe("the date control on a phone", () => {
	const WEEK = { range: { last: 7, unit: "day", includeCurrent: true } } as const;
	const onPhone = (picks: Picks, span?: string | null) => {
		vi.stubGlobal("matchMedia", phone);
		return bar(picks, span);
	};
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("says the dates in the row, with nothing picked: the row is where the dashboard's dates are read", () => {
		onPhone({}, SPAN);
		expect(screen.getByRole("button", { name: `Created showing ${SPAN}` }).textContent).toBe(
			`Created${SPAN}`,
		);
	});

	it("says them beside a pick that names no dates of its own", () => {
		const { container } = onPhone(WEEK, SPAN);
		expect(screen.getByRole("button", { name: `Created Last 7 days, ${SPAN}` })).toBeTruthy();
		expect(container.querySelector(".dd-fb-pill .dd-fb-span")?.textContent).toBe(SPAN);
	});

	it("says them in the sheet of every filter too, in place of each widget's own", () => {
		onPhone({}, SPAN);
		fireEvent.click(screen.getByRole("button", { name: "Filters" }));
		const row = within(screen.getByRole("dialog")).getByRole("button", { name: /Created/u });
		expect(row.textContent).toBe(`Created${SPAN}`);
		expect(screen.queryByText("Each widget's own")).toBeNull();
	});

	it("is the first pill of the row, wherever the dashboard lists its date control", () => {
		vi.stubGlobal("matchMedia", phone);
		render(
			<DashboardsProvider client={fakeClient([])} locale="en-US">
				<FilterBar
					controls={CONTROLS.toReversed()}
					picks={{ status: { op: "equals", values: ["todo"] } }}
					onChange={() => {}}
					span={SPAN}
				/>
			</DashboardsProvider>,
		);
		const pills = [...document.querySelectorAll(".dd-fb-pill")].map((pill) =>
			pill.getAttribute("aria-label"),
		);
		expect(pills[0]).toBe(`Created showing ${SPAN}`);
		expect(pills).toHaveLength(2);
	});

	it("says each widget has its own when the tiles share none", () => {
		onPhone({});
		expect(screen.getByRole("button", { name: "Created Each widget's own" })).toBeTruthy();
	});
});

/** Three tiles, of which only the first ever answers. */
const three: Doc = {
	...doc,
	tabs: [{ id: "main", title: "Overview", layout: (doc.tabs[0]?.layout ?? []).slice(0, 3) }],
};
const slow: DashboardsClient = {
	...fakeClient([]),
	getDashboard: (id) =>
		Promise.resolve({ id, version: 0, document: three, can: { edit: false, manage: false } }),
	async *tiles() {
		await Promise.resolve();
		yield { i: 0, ok: true, result: ranged(three.tabs[0]?.layout[0]?.widget ?? "open") };
		// The other two never answer.
		await new Promise(() => {});
	},
};

describe("a bar of the host's own", () => {
	const Own = () => <div data-testid="own-bar" />;
	const Saying = () => {
		useSaysDates();
		return <div data-testid="own-bar" />;
	};
	/** The built-in bar with an option of the host's, as a host passes one. */
	const Wrapped = (props: FilterBarProps) => <FilterBar {...props} pinned={0} />;
	const shown = (Bar: Components["FilterBar"]) =>
		render(
			<DashboardsProvider client={datedClient()} locale="en-US" components={{ FilterBar: Bar }}>
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);

	it("leaves the dates under the tabs, where they were: it may not say them", async () => {
		const { container } = shown(Own);
		await screen.findByTestId("own-bar");
		await waitFor(() => {
			expect(container.querySelector(".dd-span-all")?.textContent).toBe(SPAN);
		});
	});

	it("leaves them unsaid under the tabs too until most tiles have answered: one of three does not speak for the dashboard", async () => {
		const { container } = render(
			<DashboardsProvider client={slow} locale="en-US" components={{ FilterBar: Own }}>
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		await screen.findByTestId("own-bar");
		await screen.findAllByText("3");
		expect(container.querySelector(".dd-span-all")).toBeNull();
	});

	it("that says it says the dates is the one place they are said", async () => {
		const { container } = shown(Saying);
		await screen.findByTestId("own-bar");
		await screen.findAllByText("3");
		expect(container.querySelector(".dd-span-all")).toBeNull();
	});

	it("that wraps the built-in bar says them as it does, with nothing more to say so", async () => {
		const { container } = shown(Wrapped);
		expect(
			await screen.findByRole("button", { name: `Change Created: showing ${SPAN}` }),
		).toBeTruthy();
		expect(container.querySelector(".dd-span-all")).toBeNull();
	});
});

describe("a dashboard with a date control", () => {
	it("says its tiles' dates in the control, once, and not again under the tabs", async () => {
		const { container } = render(
			<DashboardsProvider client={datedClient()} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		expect(
			await screen.findByRole("button", { name: `Change Created: showing ${SPAN}` }),
		).toBeTruthy();
		expect(container.querySelector(".dd-span-all")).toBeNull();
		expect(container.querySelector(".dd-tile-span")).toBeNull();
	});
});
