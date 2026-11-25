import type { DrillAnswer, DrillBody, DrillState, DrillSummary } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { type DashboardsClient, DashboardsProvider, DrillPanel } from "../src/index";
import { fakeClient, receipt } from "./fake";

afterEach(cleanup);

const ignore = () => {
	// The host keeps its state.
};

const ON = { ok: true } as const;
const int = (v: number) => ({ t: "int", v: String(v) }) as const;

/** A step's summary: 10 tasks, which the caller may give a share, or take the count from. */
const summary = (over: Partial<DrillSummary> = {}): DrillSummary => ({
	value: int(10),
	itemCount: int(10),
	semantics: "rows",
	counted: true,
	can: {
		breakdown: ON,
		trend: ON,
		items: ON,
		explanation: { ok: false, code: "NOT_FORMULA", reason: "Not a formula." },
	},
	offered: [
		{ id: "task.team.name", label: "Team" },
		{ id: "task.priority", label: "Priority" },
	],
	receipt,
	column: { id: "m1", role: "measure", label: "Tasks", type: "int" },
	noun: { one: "task", other: "tasks" },
	...over,
});

/** A Breakdown by team of two rows that add up to the step's ten. */
const byTeam = (search?: string): DrillAnswer["view"] => ({
	by: "breakdown",
	member: "task.team.name",
	offered: summary().offered,
	drill: { answer: "team" },
	...(search === undefined ? {} : { search }),
	answer: {
		columns: [
			{ id: "d1", role: "dimension", label: "Team", type: "string", member: "task.team.name" },
			{ id: "m1", role: "measure", label: "Tasks", type: "int" },
		],
		rows: [
			["Core", int(6)],
			["Growth", int(4)],
		],
		status: "complete",
		receipt,
	},
});

const state: DrillState = {
	origin: { kind: "dashboard", dashboardId: "default:acme", widgetId: "byStatus", picks: {} },
	execution: "exec",
	path: ["status#0"],
	view: { by: "breakdown", member: "task.team.name" },
};

/** A panel over one answer, whatever is asked: what the header and the rows draw from. */
function show(answer: Pick<DrillAnswer, "summary" | "path" | "view">, at: DrillState = state) {
	const asked: DrillBody[] = [];
	const client: DashboardsClient = {
		...fakeClient([]),
		drill: (body) => {
			asked.push(body);
			return Promise.resolve({ ...answer, state: body.state });
		},
	};
	render(
		<DashboardsProvider client={client} locale="en-US">
			<DrillPanel state={at} onStateChange={ignore} title="By status" />
		</DashboardsProvider>,
	);
	return asked;
}

const OPEN = { label: "Status", value: "open", kind: "group" } as const;

describe("what a drill is of", () => {
	it("is named by its value, large, under its field, with its value and what it counts", async () => {
		show({ summary: summary(), path: [OPEN], view: byTeam() });
		const title = await screen.findByRole("heading", { name: "open" });
		expect(title.previousElementSibling?.textContent).toBe("Status");
		expect(document.querySelector(".dd-drill-stat")?.textContent).toBe("10Tasks");
	});

	it("draws its share as a part of its whole and says what the whole is", async () => {
		show({
			summary: summary({ share: { value: 0.25, of: "tile", total: int(40) } }),
			path: [OPEN],
			view: byTeam(),
		});
		// One sentence for a screen reader; the percent, the bar and the line under it for the eye.
		expect(await screen.findByText("25% of this chart's total of 40")).toBeTruthy();
		expect(document.querySelector(".dd-drill-share [aria-hidden]")?.textContent).toBe("25%");
		expect(document.querySelector(".dd-drill-of")?.textContent).toBe("of 40 in this chart");
		const bar = document.querySelector<HTMLElement>(".dd-drill-whole");
		expect(bar?.style.getPropertyValue("--dd-fill")).toBe("25%");
	});

	it("writes the chart's total in the places of the value it stands beside", async () => {
		const usd = { t: "decimal", v: "77643.12" } as const;
		show({
			summary: summary({
				value: usd,
				column: { id: "m1", role: "measure", label: "Revenue", type: "decimal", unit: "USD" },
				share: { value: 0.0527, of: "tile", total: { t: "decimal", v: "1473057.85" } },
			}),
			path: [OPEN],
			view: byTeam(),
		});
		await screen.findByRole("heading", { name: "open" });
		// The large value is a headline, in whole dollars; the total under it is written to match.
		expect(document.querySelector(".dd-drill-stat strong")?.textContent).toBe("$77,643");
		expect(document.querySelector(".dd-drill-of")?.textContent).toBe("of $1,473,058 in this chart");
	});

	it("says a deeper step's share of the step before, by that step's name", async () => {
		const deeper = { ...state, path: ["status#0", "core#0"] };
		show(
			{
				summary: summary({ share: { value: 0.5, of: "parent" } }),
				path: [OPEN, { label: "Team", value: "Core", kind: "group" }],
				view: byTeam(),
			},
			deeper,
		);
		expect(await screen.findByText("50% of open")).toBeTruthy();
		expect(document.querySelector(".dd-drill-of")?.textContent).toBe("of open");
	});

	it("lists the steps before it, each a way back, and not the step it is at", async () => {
		const deeper = { ...state, path: ["status#0", "core#0"] };
		show(
			{
				summary: summary(),
				path: [OPEN, { label: "Team", value: "Core", kind: "group" }],
				view: byTeam(),
			},
			deeper,
		);
		expect(await screen.findByRole("heading", { name: "Core" })).toBeTruthy();
		const steps = screen.getByRole("navigation", { name: "Analysis" });
		expect(
			within(steps)
				.getAllByRole("button")
				.map((b) => b.textContent),
		).toEqual(["Status open"]);
	});

	it("has no steps to list at the first one", async () => {
		show({ summary: summary(), path: [OPEN], view: byTeam() });
		await screen.findByRole("heading", { name: "open" });
		expect(screen.queryByRole("navigation")).toBeNull();
	});

	it("names the rows' tab for what the rows are, with how many", async () => {
		show({ summary: summary(), path: [OPEN], view: byTeam() });
		expect(await screen.findByRole("tab", { name: "Tasks 10" })).toBeTruthy();
	});

	it("names the tab by the line's own label where it counts only some of the source's rows", async () => {
		// 1,431 offers of a reason that were picked: the source's rows are every offer, so its
		// noun beside this count would say the reason was offered 1,431 times.
		const picked = summary({
			value: int(1431),
			itemCount: int(1431),
			conditional: true,
			column: { id: "m2", role: "measure", label: "Times picked", type: "int" },
			noun: { one: "time it was offered", other: "times it was offered" },
		});
		show({ summary: picked, path: [OPEN], view: byTeam() });
		expect(await screen.findByRole("tab", { name: "Times picked 1,431" })).toBeTruthy();
		expect(screen.queryByRole("tab", { name: /offered/u })).toBeNull();
	});

	it("keeps the plain name for rows the source gives no name", async () => {
		const { noun: _noun, ...unnamed } = summary();
		show({ summary: unnamed, path: [OPEN], view: byTeam() });
		expect(await screen.findByRole("tab", { name: "Records 10" })).toBeTruthy();
	});
});

describe("a Breakdown's rows", () => {
	const rows = () =>
		[...document.querySelectorAll(".dd-drill-bars > li")].map((li) =>
			[...li.querySelectorAll("span:not(:has(span))")]
				.map((cell) => cell.textContent)
				.filter((text) => text !== ""),
		);

	it("each say their share of the step's value, and end in the total they add up to", async () => {
		show({ summary: summary(), path: [OPEN], view: byTeam() });
		// A screen reader hears what the row shows, its share with it.
		await screen.findByRole("button", { name: "Core, 6, 60%" });
		expect(rows()).toEqual([
			["Team", "Tasks", "Share"],
			["Core", "6", "60%"],
			["Growth", "4", "40%"],
			["Total", "10", "100%"],
		]);
		const bars = [...document.querySelectorAll<HTMLElement>(".dd-drill-bar")];
		expect(bars.map((bar) => bar.style.inlineSize)).toEqual(["60%", "40%"]);
	});

	it("say no share where the step's value does not add up, and are sized against the largest", async () => {
		const { counted: _counted, ...rate } = summary({ semantics: "ratio" });
		show({ summary: rate, path: [OPEN], view: byTeam() });
		await screen.findByRole("button", { name: "Core, 6" });
		expect(rows()).toEqual([
			["Team", "Tasks"],
			["Core", "6"],
			["Growth", "4"],
		]);
		const bars = [...document.querySelectorAll<HTMLElement>(".dd-drill-bar")];
		expect(bars[0]?.style.inlineSize).toBe("100%");
	});

	it("say their share of a sum, whose column says its parts add up, though it counts no rows", async () => {
		// A tile's total revenue, split: the step has no share of its own and counts no rows.
		const { counted: _counted, ...sum } = summary({ value: { t: "decimal", v: "120" } });
		const usd = { type: "decimal", unit: "USD" } as const;
		const split: DrillAnswer["view"] = {
			by: "breakdown",
			member: "task.team.name",
			offered: summary().offered,
			drill: { answer: "team" },
			answer: {
				columns: [
					{ id: "d1", role: "dimension", label: "Team", type: "string", member: "task.team.name" },
					{ id: "m1", role: "measure", label: "Revenue", ...usd, additive: true },
				],
				rows: [
					["Core", { t: "decimal", v: "90" }],
					["Growth", { t: "decimal", v: "30" }],
				],
				status: "complete",
				receipt,
			},
		};
		show({
			summary: { ...sum, column: { id: "m1", role: "measure", label: "Revenue", ...usd } },
			path: [OPEN],
			view: split,
		});
		await screen.findByRole("button", { name: "Core, $90, 75%" });
		expect(rows()).toEqual([
			["Team", "Revenue", "Share"],
			["Core", "$90", "75%"],
			["Growth", "$30", "25%"],
			["Total", "$120", "100%"],
		]);
	});

	it("end in no total under a search, whose rows are only those it found", async () => {
		show({ summary: summary(), path: [OPEN], view: byTeam("Co") });
		await screen.findByRole("button", { name: "Core, 6, 60%" });
		expect(rows().at(-1)).toEqual(["Growth", "4", "40%"]);
	});

	it("offer each field as a button, the one drawn pressed, and ask for another when it is picked", async () => {
		const asked: (DrillState | undefined)[] = [];
		const client: DashboardsClient = {
			...fakeClient([]),
			drill: (body) =>
				Promise.resolve({ summary: summary(), path: [OPEN], view: byTeam(), state: body.state }),
		};
		render(
			<DashboardsProvider client={client} locale="en-US">
				<DrillPanel
					state={state}
					onStateChange={(next) => {
						asked.push(next);
					}}
					title="By status"
				/>
			</DashboardsProvider>,
		);
		const fields = await screen.findByRole("group", { name: "Break down by" });
		expect(within(fields).getByRole("button", { name: "Team", pressed: true })).toBeTruthy();
		fireEvent.click(within(fields).getByRole("button", { name: "Priority", pressed: false }));
		expect(asked.at(-1)?.view).toEqual({ by: "breakdown", member: "task.priority" });
	});
});
