import type {
	DrillAnswer,
	DrillBody,
	DrillGroupedView,
	DrillState,
} from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DrillPicture } from "../src/drill/modal-context";
import { Dashboard, type DashboardsClient, DashboardsProvider, DrillPanel } from "../src/index";
import { fakeClient, receipt } from "./fake";
import { rule } from "./stylesheet";

// The test page lays nothing out and its window has no width: the modal is given a desk's
// window, which has room for the picture's side beside the details.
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

/** The picture's columns as drawn: which are below nothing. */
const columnsIn = (picture: Element) =>
	[...picture.querySelectorAll<HTMLElement>(".dd-drill-column")].map(
		(column) => column.dataset.negative === "true",
	);

/** That client, its Over time held back until it is let go. */
function heldOverTime(asked: DrillBody[]) {
	const base = client(asked);
	let letGo = () => {};
	const held = new Promise<void>((resolve) => {
		letGo = resolve;
	});
	const slow: DashboardsClient = {
		...base,
		drill: async (body, signal) => {
			if (body.state.view.by === "trend") await held;
			return base.drill(body, signal);
		},
	};
	return {
		slow,
		letGo: () => {
			letGo();
		},
	};
}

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

/** The dashboard with a row opened, and the picture of that row over time once it is drawn. */
async function opened(with_: DashboardsClient) {
	render(
		<DashboardsProvider client={with_} locale="en-US">
			<Dashboard id="default:acme" />
		</DashboardsProvider>,
	);
	const dialog = await openRow();
	const picture = await within(dialog).findByRole("region", { name: "open over time" });
	return { dialog, picture };
}

describe("the step over time, on the picture's side of the dashboard's modal", () => {
	it("is read beside the step's view, without its summary, and names the last whole period", async () => {
		const asked: DrillBody[] = [];
		const { dialog, picture } = await opened(client(asked));
		expect(picture.closest(".dd-drill-origin")).not.toBeNull();
		expect(within(picture).getByRole("heading", { name: "open over time" })).toBeTruthy();
		expect(picture.querySelector(".dd-drill-trend-at")?.textContent).toMatch(/Oct.*2/u);
		expect(columnsIn(picture)).toEqual([false, false]);
		expect(asked.map((body) => [body.state.view.by, body.summary])).toEqual([
			["breakdown", undefined],
			["trend", false],
		]);
		// The details keep the view they opened on.
		expect(within(dialog).getByRole("tab", { name: "Breakdown", selected: true })).toBeTruthy();
	});

	it("is not also one of the details' views: the same columns twice say nothing more", async () => {
		const { dialog } = await opened(client([]));
		expect(
			within(dialog)
				.getAllByRole("tab")
				.map((tab) => tab.textContent),
		).toEqual(["Breakdown", "Tasks 3"]);
		expect(dialog.querySelectorAll(".dd-drill-columns")).toHaveLength(1);
	});

	it("is read once for a click the server seals: of the step as sealed, not as clicked too", async () => {
		const asked: DrillBody[] = [];
		await opened(sealing(asked));
		expect(trends(asked)).toEqual([["sealed:status#0"]]);
	});

	it("opens a period as the step's next step, from the answer it drew", async () => {
		const { dialog, picture } = await opened(client([]));
		fireEvent.click(within(picture).getByRole("button", { name: "Oct 2026, 2" }));
		// The dialog is now of the row and, under it, the month: the row is a step gone through.
		await waitFor(() => {
			expect(dialog.querySelectorAll(".dd-drill-steps li")).toHaveLength(1);
		});
	});

	it("is read at another grain where the reader picks one, and the details' view stays", async () => {
		const asked: DrillBody[] = [];
		const { dialog, picture } = await opened(client(asked));
		fireEvent.click(within(picture).getByRole("button", { name: "Week" }));
		await waitFor(() => {
			expect(grains(asked)).toEqual([undefined, "week"]);
		});
		// The picture is not taken away while the next one is read.
		expect(dialog.querySelector(".dd-drill-over-time[data-loading]")).toBeNull();
		expect(within(dialog).getByRole("tab", { name: "Breakdown", selected: true })).toBeTruthy();
		expect(asked.filter((body) => body.state.view.by === "breakdown")).toHaveLength(1);
	});

	it("holds its place while it is read, and the value beside it is there already", async () => {
		const { slow, letGo } = heldOverTime([]);
		render(
			<DashboardsProvider client={slow} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		const dialog = await openRow();
		await waitFor(() => {
			expect(dialog.querySelector(".dd-drill-over-time[data-loading]")).not.toBeNull();
		});
		expect(dialog.querySelector(".dd-drill-stat strong")?.textContent).toBe("3");
		letGo();
		expect(await within(dialog).findByRole("region", { name: "open over time" })).toBeTruthy();
		expect(dialog.querySelector(".dd-drill-over-time[data-loading]")).toBeNull();
	});

	it("says the step's dates, which the details then leave to it", async () => {
		const { dialog, picture } = await opened(dated([]));
		expect(picture.querySelector(".dd-drill-period")?.textContent).toBe("Oct 1 to Nov 30");
		expect(dialog.querySelector(".dd-drill-detail .dd-drill-period")).toBeNull();
	});
});

describe("whatever a step's Over time holds, the picture is drawn in its place", () => {
	it("draws one period as one column", async () => {
		const { picture } = await opened(client([], monthsOf([7])));
		expect(columnsIn(picture)).toEqual([false]);
	});

	it("draws a value below nothing apart from one above", async () => {
		const { picture } = await opened(client([], monthsOf([-12, 112])));
		expect(columnsIn(picture)).toEqual([true, false]);
	});

	it("draws a period not yet over pale, inside a dashed edge, as a dashboard's chart does", async () => {
		const { picture } = await opened(client([]));
		expect(
			[...picture.querySelectorAll<HTMLElement>(".dd-drill-column")].map(
				(column) => column.dataset.partial,
			),
		).toEqual([undefined, "true"]);
	});

	it("draws a step with no period as its title over an empty lane", async () => {
		const { picture } = await opened(client([], monthsOf([])));
		expect(within(picture).getByRole("heading", { name: "open over time" })).toBeTruthy();
		expect(columnsIn(picture)).toEqual([]);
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
		expect(document.querySelector(".dd-drill-over-time")).toBeNull();
	});
});

describe("a drill opened on Over time where the picture's side draws it", () => {
	it("shows the step's first other view instead", async () => {
		const side = document.createElement("div");
		document.body.append(side);
		const change = vi.fn<(next: DrillState | undefined, history: string) => void>();
		render(
			<DashboardsProvider client={client([])} locale="en-US">
				<DrillPicture.Provider value={side}>
					<DrillPanel
						state={{ ...placed, view: { by: "trend" } }}
						onStateChange={change}
						title="By status"
					/>
				</DrillPicture.Provider>
			</DashboardsProvider>,
		);
		await waitFor(() => {
			expect(change).toHaveBeenCalledWith({ ...placed, view: { by: "breakdown" } }, "replace");
		});
		side.remove();
	});
});

describe("the theme, of the step over time on the picture's side", () => {
	// Under a tall tile in a short window it was held to its least height, which a title on two
	// lines or a note under the grains is taller than: the columns' dates were written over the
	// grains. It grows into the room there is and gives up none of what it draws; the side scrolls.
	it("is never shorter than what it draws", () => {
		const over = rule(".dd-drill-over-time");
		expect(over).toContain("flex: 1 0 auto;");
		expect(over).toContain("min-block-size: 248px;");
		expect(rule(".dd-drill-origin")).toContain("overflow: auto;");
	});
});
