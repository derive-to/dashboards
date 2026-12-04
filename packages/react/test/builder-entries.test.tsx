import type { WireQuery } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	type BuilderExtras,
	type BuilderState,
	builderState,
	DashboardsProvider,
	type Favorites,
	WidgetBuilder,
} from "../src/index";
import { client } from "./builder-client";

afterEach(cleanup);

// What a person changes on a query they already have: a measure's own name, the rows it alone
// counts, the period it is compared with, the order and number of rows, and the description.

function must<T>(value: T | null | undefined): T {
	if (value === undefined || value === null) throw new Error("Expected a value.");
	return value;
}

const TASKS_BY_STATUS = {
	kind: "bar",
	title: "Tasks by status",
	queries: {
		main: {
			kind: "aggregate" as const,
			source: "task",
			measures: [
				{ id: "count", measure: "task.count" },
				{ id: "hours", measure: "task.hours" },
			],
			dimensions: [{ id: "status", member: "task.status" }],
			time: {
				dimension: "task.created_at",
				range: { last: 30, unit: "day" as const, includeCurrent: true },
			},
		},
	},
};

/** A host's own control in Group by: it adds a field the meta does not list, by its own name. */
const EXTRAS: BuilderExtras = {
	groups: (b) => (
		<button
			type="button"
			onClick={() => {
				b.addGroup("task.custom", { params: { field: "tier" }, label: "Plan tier" });
			}}
		>
			Add a custom field
		</button>
	),
};

/** A host that holds the builder's state, and shows the test the newest. */
function Host({ seen, favorites }: { seen: { state: BuilderState }; favorites?: Favorites }) {
	const [state, setState] = useState(() => builderState(TASKS_BY_STATUS));
	seen.state = state;
	return (
		<WidgetBuilder
			state={state}
			onStateChange={setState}
			extras={EXTRAS}
			{...(favorites === undefined ? {} : { favorites })}
		/>
	);
}

/** A widget of tasks by status, open in a builder whose state the test reads. */
async function open(favorites?: Favorites) {
	const runs: WireQuery[] = [];
	const seen = { state: builderState() };
	render(
		<DashboardsProvider client={client(runs)} locale="en-US">
			<Host seen={seen} {...(favorites === undefined ? {} : { favorites })} />
		</DashboardsProvider>,
	);
	// The builder's code loads on first mount.
	await screen.findByLabelText("Widget title");
	return { runs, state: () => seen.state, query: () => must(seen.state.query) };
}

const section = (name: string) => {
	const toggle = screen.getByRole("button", { name: new RegExp(`^${name}`, "u") });
	fireEvent.click(toggle);
	return must(toggle.closest("section") ?? undefined);
};

describe("a measure in the builder", () => {
	it("takes a name of its own, which the tile and the title then say", async () => {
		const at = await open();
		const measures = section("Measure");
		fireEvent.click(await within(measures).findByRole("button", { name: /^Tasks/u }));
		fireEvent.change(within(measures).getByLabelText("Name"), { target: { value: "Open work" } });
		expect(at.query().measures[0]).toMatchObject({ id: "count", label: "Open work" });
		fireEvent.change(within(measures).getByLabelText("Name"), { target: { value: "" } });
		expect(at.query().measures[0]).toEqual({ id: "count", measure: "task.count" });
	});

	it("moves among the measures by the arrow keys on its grip", async () => {
		const at = await open();
		const measures = section("Measure");
		const grips = await within(measures).findAllByRole("button", { name: /reorder/u });
		fireEvent.keyDown(must(grips[0]), { key: "ArrowDown" });
		expect(at.query().measures.map((m) => m.id)).toEqual(["hours", "count"]);
	});

	it("counts only the rows of a filter of its own, the other measures untouched", async () => {
		const at = await open();
		const measures = section("Measure");
		fireEvent.click(await within(measures).findByRole("button", { name: /^Tasks/u }));
		fireEvent.click(within(measures).getByRole("button", { name: "+ Filter" }));
		const search = await within(measures).findByRole("combobox");
		fireEvent.change(search, { target: { value: "status" } });
		fireEvent.keyDown(search, { key: "Enter" });
		fireEvent.click(await within(measures).findByRole("button", { name: "done" }));
		fireEvent.click(within(measures).getByRole("button", { name: "Add filter" }));
		const [first, second] = at.query().measures;
		expect(first?.filter).toMatchObject({
			all: [{ member: "task.status", op: "in", values: ["done"] }],
		});
		expect(second?.filter).toBeUndefined();
		expect(at.query().filters).toBeUndefined();
		await waitFor(() => {
			expect(at.runs.at(-1)?.measures[0]?.filter).toBeDefined();
		});
	});
});

describe("a group in the builder", () => {
	it("takes a name of its own for its column; empty goes back to the field's", async () => {
		const at = await open();
		const groups = section("Group by");
		fireEvent.click(await within(groups).findByRole("button", { name: /^Status/u }));
		fireEvent.change(within(groups).getByLabelText("Name"), { target: { value: "Stage" } });
		expect(at.query().dimensions?.[0]).toMatchObject({ id: "status", label: "Stage" });
		expect(within(groups).getByRole("button", { name: /^Stage/u })).toBeTruthy();
		fireEvent.change(within(groups).getByLabelText("Name"), { target: { value: "" } });
		expect(at.query().dimensions?.[0]?.label).toBeUndefined();
	});

	it("is added by a host's own control, with the parameters and the name the host gives", async () => {
		const at = await open();
		const groups = section("Group by");
		fireEvent.click(within(groups).getByRole("button", { name: "Add a custom field" }));
		expect(at.query().dimensions?.[1]).toMatchObject({
			member: "task.custom",
			params: { field: "tier" },
			label: "Plan tier",
		});
		expect(await within(groups).findByRole("button", { name: /^Plan tier/u })).toBeTruthy();
		// The same field asked the same way is one group; asked another way, it is another.
		fireEvent.click(within(groups).getByRole("button", { name: "Add a custom field" }));
		expect(at.query().dimensions).toHaveLength(2);
	});
});

describe("favorite fields to group by", () => {
	it("lists the host's favorites first, and a star changes them", async () => {
		const toggle = vi.fn<(member: string) => void>();
		await open({ members: ["task.assignee.name"], heading: "Favorites", toggle });
		fireEvent.click(within(section("Group by")).getByRole("button", { name: "+ Add" }));
		const [first] = await screen.findAllByRole("option");
		expect(first?.textContent).toContain("Assignee");
		expect(screen.getByText("Favorites")).toBeTruthy();
		// The star sits beside its option, in the same row.
		const row = must(must(first).parentElement);
		fireEvent.click(within(row).getByRole("button", { name: /^Favorite/u }));
		expect(toggle).toHaveBeenCalledWith("task.assignee.name");
	});

	it("shows a plain star on a favorite this person cannot change", async () => {
		await open({
			members: ["task.assignee.name"],
			heading: "Favorites",
			toggle: vi.fn<(member: string) => void>(),
			canToggle: () => false,
		});
		fireEvent.click(within(section("Group by")).getByRole("button", { name: "+ Add" }));
		const [first] = await screen.findAllByRole("option");
		const row = must(must(first).parentElement);
		expect(within(row).queryByRole("button", { name: /^Favorite/u })).toBeNull();
		expect(within(row).getByRole("img", { name: "Favorite" })).toBeTruthy();
	});
});

describe("a query's comparison, order and rows in the builder", () => {
	it("compares with the period before, or the same period a year before", async () => {
		const at = await open();
		const time = section("Over time");
		fireEvent.change(within(time).getByLabelText("Compare with"), {
			target: { value: "previous_year" },
		});
		expect(at.query().time?.compare).toBe("previous_year");
		fireEvent.change(within(time).getByLabelText("Compare with"), { target: { value: "none" } });
		expect(at.query().time?.compare).toBeUndefined();
	});

	it("compares with the same span a count of units back", async () => {
		const at = await open();
		const time = section("Over time");
		fireEvent.change(within(time).getByLabelText("Compare with"), { target: { value: "back" } });
		expect(at.query().time?.compare).toEqual({ back: 1, unit: "week" });
		fireEvent.change(within(time).getByLabelText("How many back"), { target: { value: "4" } });
		fireEvent.change(within(time).getByLabelText("Unit"), { target: { value: "month" } });
		expect(at.query().time?.compare).toEqual({ back: 4, unit: "month" });
	});

	it("drops the order of the rows with the entry it was by, so the query still reads", async () => {
		const at = await open();
		const sort = section("Sort");
		fireEvent.change(within(sort).getByLabelText("Sort by"), { target: { value: "hours" } });
		expect(at.query().order).toHaveLength(1);
		const measures = section("Measure");
		fireEvent.click(within(measures).getByRole("button", { name: "Remove Hours logged" }));
		expect(at.query().measures.map((m) => m.id)).toEqual(["count"]);
		expect(at.query().order).toBeUndefined();
	});

	it("orders the rows by an entry, either way, and keeps the first of them", async () => {
		const at = await open();
		const sort = section("Sort");
		fireEvent.change(within(sort).getByLabelText("Sort by"), { target: { value: "hours" } });
		expect(at.query().order).toEqual([{ id: "o1", by: "hours", dir: "desc" }]);
		fireEvent.click(within(sort).getByRole("button", { name: "Lowest first" }));
		expect(at.query().order).toEqual([{ id: "o1", by: "hours", dir: "asc" }]);
		fireEvent.change(within(sort).getByRole("spinbutton"), { target: { value: "5" } });
		expect(at.query().limit).toBe(5);
		fireEvent.change(within(sort).getByRole("spinbutton"), { target: { value: "" } });
		expect(at.query().limit).toBeUndefined();
		fireEvent.change(within(sort).getByLabelText("Sort by"), { target: { value: "" } });
		expect(at.query().order).toBeUndefined();
	});
});

describe("a widget's description in the builder", () => {
	it("is typed under the title and saved with the widget; empty removes it", async () => {
		const at = await open();
		fireEvent.change(screen.getByLabelText("Description"), {
			target: { value: "Work by where it stands" },
		});
		expect(at.state().description).toBe("Work by where it stands");
		// The preview says it under its title, as the tile on a dashboard will.
		expect(document.querySelector(".dd-builder-preview .dd-tile-description")?.textContent).toBe(
			"Work by where it stands",
		);
		fireEvent.change(screen.getByLabelText("Description"), { target: { value: "" } });
		expect(at.state().description).toBeUndefined();
	});
});

describe("a number's target in the builder", () => {
	it("is a figure typed in place: a calc of its own, changed in place, gone when cleared", async () => {
		const at = await open();
		fireEvent.click(screen.getByRole("button", { name: "Number" }));
		const figure = await screen.findByLabelText("or type a number");
		fireEvent.change(figure, { target: { value: "90" } });
		expect(at.query().calc).toEqual([
			// Read in the terms of the value it is beside (its unit, its scale).
			{
				id: "target__figure",
				formula: { lit: 90 },
				label: "Target",
				readsAs: "count",
				typedFor: "target",
			},
		]);
		expect(at.state().display?.target).toBe("target__figure");
		fireEvent.change(screen.getByLabelText("or type a number"), { target: { value: "95" } });
		expect(at.query().calc).toEqual([
			{
				id: "target__figure",
				formula: { lit: 95 },
				label: "Target",
				readsAs: "count",
				typedFor: "target",
			},
		]);
		fireEvent.change(screen.getByLabelText("or type a number"), { target: { value: "" } });
		expect(at.query().calc).toHaveLength(0);
		expect(at.state().display?.target).toBeUndefined();
	});

	it("goes when the target names an entry instead, or the kind takes no target", async () => {
		const at = await open();
		fireEvent.click(screen.getByRole("button", { name: "Number" }));
		fireEvent.change(await screen.findByLabelText("or type a number"), { target: { value: "90" } });
		fireEvent.change(screen.getByLabelText("Target"), { target: { value: "hours" } });
		expect(at.state().display?.target).toBe("hours");
		expect(at.query().calc).toHaveLength(0);
		fireEvent.change(screen.getByLabelText("or type a number"), { target: { value: "40" } });
		fireEvent.click(screen.getByRole("button", { name: "Table" }));
		expect(at.state().display?.target).toBeUndefined();
		expect(at.query().calc).toHaveLength(0);
	});

	it("is its figure alone, under its own name, for a number of one measure", async () => {
		const at = await open();
		fireEvent.click(screen.getByRole("button", { name: "Number" }));
		const measures = section("Measure");
		fireEvent.click(within(measures).getByRole("button", { name: "Remove Hours logged" }));
		const target = await screen.findByRole("spinbutton", { name: "Target" });
		fireEvent.change(target, { target: { value: "12" } });
		expect(at.state().display?.target).toBe("target__figure");
		expect(at.query().calc?.[0]).toMatchObject({ formula: { lit: 12 } });
	});
});
