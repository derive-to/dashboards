import type { WireQuery } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { type BuilderState, builderState, DashboardsProvider, WidgetBuilder } from "../src/index";
import { client } from "./builder-client";

afterEach(cleanup);

// What a person changes on a query they already have: a measure's own name, the rows it alone
// counts, the period it is compared with, the order and number of rows, and the description.

function must<T>(value: T | undefined): T {
	if (value === undefined) throw new Error("Expected a value.");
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
			time: { dimension: "task.created_at", range: { last: 30, unit: "day" as const } },
		},
	},
};

/** A host that holds the builder's state, and shows the test the newest. */
function Host({ seen }: { seen: { state: BuilderState } }) {
	const [state, setState] = useState(() => builderState(TASKS_BY_STATUS));
	seen.state = state;
	return <WidgetBuilder state={state} onStateChange={setState} />;
}

/** A widget of tasks by status, open in a builder whose state the test reads. */
async function open() {
	const runs: WireQuery[] = [];
	const seen = { state: builderState() };
	render(
		<DashboardsProvider client={client(runs)} locale="en-US">
			<Host seen={seen} />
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
		fireEvent.click(within(measures).getByRole("button", { name: "Add condition" }));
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

	it("orders the rows by an entry, either way, and keeps the first of them", async () => {
		const at = await open();
		const sort = section("Sort and rows");
		fireEvent.change(within(sort).getByLabelText("Order rows by"), { target: { value: "hours" } });
		expect(at.query().order).toEqual([{ id: "o1", by: "hours", dir: "desc" }]);
		fireEvent.click(within(sort).getByRole("button", { name: "Lowest first" }));
		expect(at.query().order).toEqual([{ id: "o1", by: "hours", dir: "asc" }]);
		fireEvent.change(within(sort).getByRole("spinbutton"), { target: { value: "5" } });
		expect(at.query().limit).toBe(5);
		fireEvent.change(within(sort).getByRole("spinbutton"), { target: { value: "" } });
		expect(at.query().limit).toBeUndefined();
		fireEvent.change(within(sort).getByLabelText("Order rows by"), { target: { value: "" } });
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
		fireEvent.change(screen.getByLabelText("Description"), { target: { value: "" } });
		expect(at.state().description).toBeUndefined();
	});
});
