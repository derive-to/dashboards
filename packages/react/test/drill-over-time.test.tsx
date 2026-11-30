import type {
	DrillAnswer,
	DrillBody,
	DrillGroupedView,
	DrillState,
} from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Dashboard, type DashboardsClient, DashboardsProvider, DrillPanel } from "../src/index";
import { fakeClient, receipt } from "./fake";

// The test page lays nothing out and its window has no width: the modal is given a desk's
// window. In it the step over time is one of the views, read only when its tab is opened.
beforeEach(() => {
	vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(1440);
	vi.stubGlobal("innerWidth", 1440);
	vi.stubGlobal("innerHeight", 900);
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

const october = { label: "2026-10-01", from: "2026-10-01T00:00:00Z", to: "2026-11-01T00:00:00Z" };
const november = {
	label: "2026-11-01",
	from: october.to,
	to: "2026-12-01T00:00:00Z",
	partial: "end" as const,
};

/** A step over time: one whole month and the month now running, by month or by week. */
const overTime: DrillGroupedView = {
	by: "trend",
	grain: "month",
	grains: ["week", "month"],
	offered: [],
	drill: { answer: "sealed" },
	answer: {
		columns: [
			{ id: "t", type: "time", role: "time", grain: "month", label: "Month" },
			{ id: "m1", role: "measure", type: "int", label: "Tasks" },
		],
		rows: [
			[october.label, 2],
			[november.label, 1],
		],
		time: { grain: "month", buckets: [october, november] },
		receipt,
		status: "complete",
	},
};

/** The fake client, with a step's Over time answered as a server would. */
function client(asked: DrillBody[], trend: DrillAnswer["view"] = overTime): DashboardsClient {
	const base = fakeClient([], asked);
	return {
		...base,
		drill: async (body, signal) => {
			const answer = await base.drill(body, signal);
			return body.state.view.by === "trend"
				? { ...answer, state: body.state, view: trend }
				: answer;
		},
	};
}

/** A step over time with these values, a period each, whole months from January. */
function monthsOf(values: readonly number[]): DrillGroupedView {
	const buckets = values.map((_, i) => ({
		label: `2026-${String((i % 12) + 1).padStart(2, "0")}-01#${String(i)}`,
		from: october.from,
		to: october.to,
	}));
	return {
		...overTime,
		answer: {
			...overTime.answer,
			rows: values.map((value, i) => [buckets[i]?.label ?? "", value]),
			time: { grain: "month", buckets },
		},
	};
}

/** The columns as drawn: which are below nothing. */
const columnsIn = (view: Element) =>
	[...view.querySelectorAll<HTMLElement>(".dd-drill-column")].map(
		(column) => column.dataset.negative === "true",
	);

/** A step as a server writes it back: sealed, however the click wrote it. */
const seal = (step: string) => (step.startsWith("sealed:") ? step : `sealed:${step}`);

/** That client, sealing each state it answers, as a server does a click. */
function sealing(asked: DrillBody[]): DashboardsClient {
	const base = client(asked);
	return {
		...base,
		drill: async (body, signal) => {
			const answer = await base.drill(body, signal);
			return { ...answer, state: { ...answer.state, path: answer.state.path.map(seal) } };
		},
	};
}

/** That client, its steps' values dated: of October and November. */
function dated(asked: DrillBody[]): DashboardsClient {
	const base = client(asked);
	const range = { from: october.from, to: november.to };
	return {
		...base,
		drill: async (body, signal) => {
			const answer = await base.drill(body, signal);
			return answer.summary === undefined
				? answer
				: { ...answer, summary: { ...answer.summary, range } };
		},
	};
}

/** The trend reads among what was asked, each as the path it was asked of. */
const trends = (asked: DrillBody[]) =>
	asked.filter((body) => body.state.view.by === "trend").map((body) => body.state.path);

/** The grains the step over time was read at, in the order it was asked. */
const grains = (asked: DrillBody[]) =>
	asked.flatMap((body) => (body.state.view.by === "trend" ? [body.state.view.grain] : []));

const openRow = async () => {
	fireEvent.click(
		await screen.findByRole("button", { name: /^open, 3\. Open what is behind it\.$/u }),
	);
	return screen.findByRole("dialog", { name: "By status" });
};

/** The dashboard with a row opened, its first view drawn. */
async function opened(with_: DashboardsClient) {
	render(
		<DashboardsProvider client={with_} locale="en-US">
			<Dashboard id="default:acme" />
		</DashboardsProvider>,
	);
	const dialog = await openRow();
	await within(dialog).findByRole("tab", { name: "Breakdown", selected: true });
	return dialog;
}

/** The dashboard with a row opened on its Over time tab, and the view once its columns are drawn. */
async function overTimeOf(with_: DashboardsClient) {
	const dialog = await opened(with_);
	fireEvent.click(within(dialog).getByRole("tab", { name: "Over time" }));
	await within(dialog).findByRole("tab", { name: "Over time", selected: true });
	await waitFor(() => {
		expect(dialog.querySelector(".dd-drill-body .dd-drill-trend")).not.toBeNull();
	});
	return dialog;
}

describe("the step over time, in the dashboard's modal", () => {
	it("is not read until its tab is opened", async () => {
		const asked: DrillBody[] = [];
		const dialog = await opened(client(asked));
		expect(asked.map((body) => body.state.view.by)).toEqual(["breakdown"]);
		expect(dialog.querySelector(".dd-drill-columns")).toBeNull();
	});

	it("is a tab among the step's views", async () => {
		const dialog = await opened(client([]));
		expect(
			within(dialog)
				.getAllByRole("tab")
				.map((tab) => tab.textContent),
		).toEqual(["Breakdown", "Over time", "Tasks 3"]);
	});

	it("is read once its tab is opened, of the step as the server sealed it", async () => {
		const asked: DrillBody[] = [];
		await overTimeOf(sealing(asked));
		expect(trends(asked)).toEqual([["sealed:status#0"]]);
	});

	it("offers its grains as its By choices, and reads the one picked", async () => {
		const asked: DrillBody[] = [];
		const dialog = await overTimeOf(client(asked));
		fireEvent.click(within(dialog).getByRole("button", { name: "Week" }));
		await waitFor(() => {
			expect(grains(asked)).toEqual([undefined, "week"]);
		});
	});

	it("leaves the step's dates to the subject, under the value", async () => {
		const dialog = await opened(dated([]));
		expect(dialog.querySelector(".dd-drill-subject .dd-drill-period")?.textContent).toBe(
			"Oct 1 to Nov 30",
		);
	});
});

describe("whatever a step's Over time holds, its tab draws it", () => {
	it("draws one period as one column", async () => {
		const dialog = await overTimeOf(client([], monthsOf([7])));
		expect(columnsIn(dialog)).toEqual([false]);
	});

	it("draws a value below nothing apart from one above", async () => {
		const dialog = await overTimeOf(client([], monthsOf([-12, 112])));
		expect(columnsIn(dialog)).toEqual([true, false]);
	});

	it("draws a period not yet over pale, inside a dashed edge, as a dashboard's chart does", async () => {
		const dialog = await overTimeOf(client([]));
		expect(
			[...dialog.querySelectorAll<HTMLElement>(".dd-drill-column")].map(
				(column) => column.dataset.partial,
			),
		).toEqual([undefined, "true"]);
	});
});

const placed: DrillState = {
	origin: { kind: "dashboard", dashboardId: "default:acme", widgetId: "byStatus", picks: {} },
	execution: "exec",
	path: ["status#0"],
	view: { by: "breakdown", member: "task.team.name" },
};

describe("a panel a host places itself", () => {
	it("reads only the view it shows, and has Over time among its views", async () => {
		const asked: DrillBody[] = [];
		render(
			<DashboardsProvider client={client(asked)} locale="en-US">
				<DrillPanel state={placed} onStateChange={() => {}} title="By status" />
			</DashboardsProvider>,
		);
		expect(await screen.findByRole("button", { name: "Core, 3" })).toBeTruthy();
		expect(asked.map((body) => body.state.view.by)).toEqual(["breakdown"]);
		expect(screen.getByRole("tab", { name: "Over time" })).toBeTruthy();
	});

	it("opened on Over time, stays on Over time", async () => {
		const change = vi.fn<(next: DrillState | undefined, history: string) => void>();
		render(
			<DashboardsProvider client={client([])} locale="en-US">
				<DrillPanel
					state={{ ...placed, view: { by: "trend" } }}
					onStateChange={change}
					title="By status"
				/>
			</DashboardsProvider>,
		);
		expect(await screen.findByRole("tab", { name: "Over time", selected: true })).toBeTruthy();
		expect(change.mock.calls.filter(([next]) => next?.view.by !== "trend")).toEqual([]);
	});
});
