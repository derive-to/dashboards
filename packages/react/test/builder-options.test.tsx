import type { StoredQuery, Widget, WireQuery } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DashboardsProvider, WidgetBuilder } from "../src/index";
import { client } from "./builder-client";

afterEach(cleanup);
const noop = (): void => {};

const TWO_MEASURES: StoredQuery = {
	kind: "aggregate",
	source: "task",
	measures: [
		{ id: "count", measure: "task.count" },
		{ id: "hours", measure: "task.hours" },
	],
};
const GROUPED: StoredQuery = {
	...TWO_MEASURES,
	dimensions: [{ id: "status", member: "task.status" }],
};

const LISTED: StoredQuery = {
	...TWO_MEASURES,
	dimensions: [
		{ id: "status", member: "task.status" },
		{ id: "created", member: "task.createdAt" },
	],
};

const widgetOf = (kind: string, main: StoredQuery, display?: Widget["display"]): Widget => ({
	kind,
	title: "Tasks",
	queries: { main },
	...(display === undefined ? {} : { display }),
});

/** The builder over a widget, with its Options section; `runs` collects every query it sent. */
async function opened(initial: Widget, runs: WireQuery[] = []) {
	const onSave = vi.fn<(w: Widget) => void>();
	render(
		<DashboardsProvider client={client(runs)} locale="en-US">
			<WidgetBuilder initial={initial} onSave={onSave} onCancel={noop} />
		</DashboardsProvider>,
	);
	await expect.poll(() => runs.length).toBeGreaterThan(0);
	await screen.findAllByText(/Hours logged/u);
	const save = () => {
		fireEvent.click(screen.getByRole("button", { name: "Save" }));
		return onSave.mock.calls.at(-1)?.[0];
	};
	return { save };
}

const preview = () => {
	const found = document.querySelector<HTMLElement>(".dd-builder-preview");
	if (found === null) throw new Error("Expected the preview.");
	return found;
};

describe("the builder's display options", () => {
	it("sets a number's second figure, drawn under the number, without asking again", async () => {
		const runs: WireQuery[] = [];
		const { save } = await opened(widgetOf("number", TWO_MEASURES), runs);
		const second = screen.getByRole("combobox", { name: "Second figure" });
		expect(second.getAttribute("aria-describedby")).toBeTruthy();
		expect(
			within(second)
				.getAllByRole("option")
				.map((o) => o.textContent),
		).toEqual(["None", "Tasks", "Hours logged"]);
		expect(screen.getByRole("combobox", { name: "Main figure" })).toBeTruthy();
		const asked = runs.length;
		fireEvent.change(second, { target: { value: "hours" } });
		await expect
			.poll(() => preview().querySelector(".dd-number-secondary")?.textContent)
			.toContain("task.hours");
		expect(save()?.display).toEqual({ secondary: "hours" });
		fireEvent.change(second, { target: { value: "" } });
		expect(save()).not.toHaveProperty("display");
		expect(runs.length).toBe(asked);
	});

	it("ticks bars for a table's measure and writes amounts in full", async () => {
		const { save } = await opened(widgetOf("table", GROUPED));
		const bars = screen.getByRole("group", { name: "Bars" });
		expect(preview().querySelector(".dd-table-bar")).toBeNull();
		fireEvent.click(within(bars).getByRole("checkbox", { name: "Hours logged" }));
		await expect.poll(() => preview().querySelector(".dd-table-bar")).not.toBeNull();
		fireEvent.click(screen.getByRole("checkbox", { name: "Write amounts in full" }));
		expect(save()?.display).toEqual({ bars: ["hours"], full: true });
		fireEvent.click(within(bars).getByRole("checkbox", { name: "Hours logged" }));
		fireEvent.click(screen.getByRole("checkbox", { name: "Write amounts in full" }));
		expect(save()).not.toHaveProperty("display");
	});

	it("shows a code-made widget's options set, and saves it unchanged when untouched", async () => {
		const made = widgetOf("table", GROUPED, {
			bars: ["count"],
			compact: true,
			empty: "No tasks yet",
			comparisons: { done: ["task.status"] },
		});
		const { save } = await opened(made);
		const bars = screen.getByRole("group", { name: "Bars" });
		expect(within(bars).getByRole<HTMLInputElement>("checkbox", { name: "Tasks" }).checked).toBe(
			true,
		);
		expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "Closer rows" }).checked).toBe(
			true,
		);
		expect(
			screen.getByRole<HTMLInputElement>("textbox", { name: "When there is no data" }).value,
		).toBe("No tasks yet");
		expect(save()).toEqual(made);
	});

	it("ticks what a list writes under its title by itself, and saves the line cleared", async () => {
		const { save } = await opened(widgetOf("list", LISTED));
		const under = screen.getByRole("group", { name: "Under the title" });
		const box = (name: string) => within(under).getByRole<HTMLInputElement>("checkbox", { name });
		expect([box("Status").checked, box("Created").checked]).toEqual([false, true]);
		fireEvent.click(box("Created"));
		expect([box("Status").checked, box("Created").checked]).toEqual([false, false]);
		expect(save()?.display).toEqual({ subtitle: [] });
	});

	it("says which options a change of kind cleared, until the next change", async () => {
		await opened(widgetOf("table", GROUPED, { bars: ["count"], compact: true }));
		expect(screen.queryByText(/^Cleared/u)).toBeNull();
		const kinds = screen.getByRole("group", { name: "Chart" });
		fireEvent.click(within(kinds).getByRole("button", { name: "Number" }));
		const said = await screen.findByText(
			"Cleared Bars, Closer rows: they no longer fit this tile.",
		);
		expect(said.closest('[role="status"]')).not.toBeNull();
		fireEvent.click(screen.getByRole("checkbox", { name: "Keep its own dates" }));
		expect(screen.queryByText(/^Cleared/u)).toBeNull();
	});

	it("saves a text when it changes, trimmed", async () => {
		const { save } = await opened(widgetOf("number", TWO_MEASURES));
		const empty = screen.getByRole("textbox", { name: "When there is no data" });
		fireEvent.change(empty, { target: { value: "  Nothing yet " } });
		fireEvent.blur(empty);
		expect(save()?.display).toEqual({ empty: "Nothing yet" });
	});

	it("says when a kind has nothing of its own to set", async () => {
		await opened(widgetOf("heatmap", TWO_MEASURES));
		expect(screen.getByText("Nothing to set for this kind")).toBeTruthy();
		expect(screen.getByRole("checkbox", { name: "Keep its own dates" })).toBeTruthy();
	});
});
