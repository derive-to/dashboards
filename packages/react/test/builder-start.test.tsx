import type { WireQuery } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DashboardsProvider, WidgetBuilder } from "../src/index";
import { client } from "./builder-client";
import { choose } from "./choose";
import { META } from "./fixtures";
import { rule } from "./stylesheet";

afterEach(cleanup);

// The builder's first minute. Its first screen shows what can be made before anything is
// picked; a kind picked draws what its name says, or the builder says what it still asks for
// and offers it, one press each.

const noop = (): void => {};

function must<T>(value: T | undefined): T {
	if (value === undefined) throw new Error("Expected a value.");
	return value;
}
const drawsNothing = () => null;
const KINDS = {
	line: drawsNothing,
	bar: drawsNothing,
	heatmap: drawsNothing,
	funnel: drawsNothing,
	calendar: drawsNothing,
};

/** A new widget's builder, with the kinds a chart kit adds; the queries its preview runs. */
function open(): WireQuery[] {
	const runs: WireQuery[] = [];
	render(
		<DashboardsProvider client={client(runs)} locale="en-US" renderers={KINDS}>
			<WidgetBuilder onSave={noop} onCancel={noop} />
		</DashboardsProvider>,
	);
	return runs;
}

const kind = (name: string) =>
	within(screen.getByRole("group", { name: "Chart" })).getByRole("button", { name });

/** Picks the first measure the search finds for what is typed. */
async function pick(text: string) {
	const search = await screen.findByRole("combobox");
	await screen.findByText("Hours logged");
	fireEvent.change(search, { target: { value: text } });
	fireEvent.keyDown(search, { key: "Enter" });
}

/** What the builder says the kind still asks for, and the offers after it. */
function needs() {
	const note = document.querySelector<HTMLElement>(".dd-builder-needs");
	const offers = [...(note?.querySelectorAll("button") ?? [])].map((b) => b.textContent);
	return { said: note?.querySelector("[role=status]")?.textContent, offers };
}

const offer = (name: string) => {
	const note = document.querySelector<HTMLElement>(".dd-builder-needs");
	if (note === null) throw new Error("The builder says no need.");
	fireEvent.click(within(note).getByRole("button", { name }));
};

describe("the builder's first screen", () => {
	it("shows the kinds that can be made, the one picked pressed and sketched, before any measure", async () => {
		open();
		await screen.findByText("Hours logged");
		expect(kind("Number").getAttribute("aria-pressed")).toBe("true");
		expect(kind("Line").title).toBe("A value over time.");
		const empty = document.querySelector(".dd-builder-empty");
		const sketched = () => empty?.querySelector<SVGElement>(".dd-kind-sketch")?.dataset["kind"];
		expect(sketched()).toBe("number");
		expect(empty?.textContent).toContain("Pick a measure to see a chart");
		fireEvent.click(kind("Heatmap"));
		expect(sketched()).toBe("heatmap");
		// What the kind is, a pointer away: the empty chart says only what to do.
		expect(empty?.querySelector("b")?.title).toBe(
			"Two fields crossed, each cell shaded by its value.",
		);
		// Nothing is asked for while there is nothing to ask it of.
		expect(needs()).toEqual({ said: "", offers: [] });
	});

	it("starts in the search for a measure, where the keys its hint names work; a widget being edited starts on its name", async () => {
		open();
		const search = await screen.findByRole("combobox");
		expect(document.activeElement).toBe(search);
		cleanup();
		render(
			<DashboardsProvider client={client([])} locale="en-US">
				<WidgetBuilder
					initial={{
						kind: "number",
						title: "Tasks",
						queries: {
							main: {
								kind: "aggregate",
								source: "task",
								measures: [{ id: "count", measure: "task.count" }],
							},
						},
					}}
					onSave={noop}
					onCancel={noop}
				/>
			</DashboardsProvider>,
		);
		expect(document.activeElement).toBe(screen.getByLabelText("Widget title"));
	});

	it("gives its list of measures the window's height, not a few rows of it", () => {
		expect(rule('.dd-builder[data-empty="true"] .dd-picker-list')).toMatch(/max-height: max\(/u);
	});
});

describe("a kind picked in the builder", () => {
	it("is kept when picked first: a line then a measure is that measure by day, and named so", async () => {
		const runs = open();
		await screen.findByText("Hours logged");
		fireEvent.click(kind("Line"));
		await pick("hou");
		await expect.poll(() => runs.at(-1)?.time?.grain).toBe("day");
		expect(kind("Line").getAttribute("aria-pressed")).toBe("true");
		expect(screen.getByLabelText<HTMLInputElement>("Widget title").value).toBe(
			"Hours logged per day",
		);
		expect(needs().said).toBe("");
	});

	it("says what it still asks for, and each offer taken answers it: a heatmap of one value asks for two fields", async () => {
		const runs = open();
		await pick("tasks");
		fireEvent.click(kind("Heatmap"));
		expect(needs()).toEqual({
			said: "A heatmap crosses two fields: one down, one across.",
			offers: ["Status", "Assignee › Name", "Over time"],
		});
		offer("Status");
		expect(needs().offers).toEqual(["Assignee › Name", "Over time"]);
		// The chip pressed is gone: focus is on the kind it was pressed for, not on the page.
		expect(document.activeElement).toBe(kind("Heatmap"));
		offer("Over time");
		expect(needs()).toEqual({ said: "", offers: [] });
		await expect
			.poll(() => [runs.at(-1)?.dimensions?.map((d) => d.member), runs.at(-1)?.time?.grain])
			.toEqual([["task.status"], "day"]);
	});

	it("offers a calendar its days, where the widget is drawn by another grain", async () => {
		const runs = open();
		fireEvent.click(kind("Line"));
		await pick("tasks");
		fireEvent.click(screen.getByRole("button", { name: /^Over time/u }));
		choose(screen.getByLabelText("Group dates by"), "week");
		fireEvent.click(kind("Calendar"));
		expect(needs().offers).toEqual(["By day"]);
		offer("By day");
		expect(needs()).toEqual({ said: "", offers: [] });
		await expect.poll(() => runs.at(-1)?.time?.grain).toBe("day");
	});

	it("offers the whole period to a funnel drawn over time, which has no time axis", async () => {
		open();
		fireEvent.click(kind("Line"));
		await pick("tasks");
		fireEvent.click(kind("Funnel"));
		expect(needs()).toEqual({
			said: "A funnel has no time axis: it draws the whole period.",
			offers: ["Whole period"],
		});
		offer("Whole period");
		// Its dates are not offered back: they are what it just gave up.
		expect(needs()).toEqual({
			said: "A funnel draws steps: add another measure, or group by a field.",
			offers: ["Status", "Assignee › Name"],
		});
	});

	it("offers the first few fields and a search for the rest, which opens Group by on its search whatever it holds", async () => {
		const [task, ...others] = META.sources;
		const fields = ["Plan", "Region", "Team", "Priority", "Label"].map((label) => ({
			id: `task.${label.toLowerCase()}`,
			label,
			type: "string" as const,
		}));
		const wide = {
			sources: [{ ...must(task), dimensions: [...fields, ...must(task).dimensions] }, ...others],
		};
		render(
			<DashboardsProvider
				client={{ ...client([]), meta: () => Promise.resolve(wide) }}
				locale="en-US"
				renderers={KINDS}
			>
				<WidgetBuilder onSave={noop} onCancel={noop} />
			</DashboardsProvider>,
		);
		await pick("tasks");
		fireEvent.click(kind("Heatmap"));
		expect(needs().offers).toEqual([
			"Plan",
			"Region",
			"Team",
			"Priority",
			"More fields",
			"Over time",
		]);
		offer("Plan");
		offer("More fields");
		const search = screen.getByRole("combobox");
		expect(search.closest(".dd-builder-section")?.textContent).toContain("Group by");
		// Left with a field already there, the section stays open on it.
		fireEvent.keyDown(search, { key: "Escape" });
		expect(screen.queryByRole("combobox")).toBeNull();
		expect(screen.getByRole("button", { name: "Remove Plan" })).toBeTruthy();
	});

	it("asks nothing of a number or a table", async () => {
		open();
		await pick("tasks");
		for (const name of ["Number", "Table"]) {
			fireEvent.click(kind(name));
			expect(needs()).toEqual({ said: "", offers: [] });
		}
	});
});

describe("Group by, opened with no field yet", () => {
	it("is the search for one, and folds back when the search is left", async () => {
		open();
		await pick("tasks");
		fireEvent.click(screen.getByRole("button", { name: /^Group by/u, expanded: false }));
		const search = screen.getByRole("combobox");
		expect(document.activeElement).toBe(search);
		fireEvent.keyDown(search, { key: "Escape" });
		expect(screen.queryByRole("combobox")).toBeNull();
		expect(screen.getByRole("button", { name: /^Group by/u, expanded: false })).toBeTruthy();
	});

	it("stays open on the field picked, with its top values to set", async () => {
		open();
		await pick("tasks");
		fireEvent.click(screen.getByRole("button", { name: /^Group by/u, expanded: false }));
		fireEvent.mouseDown(await screen.findByText("Status"));
		expect(screen.queryByRole("combobox")).toBeNull();
		expect(screen.getByRole("button", { name: /^Group by/u, expanded: true })).toBeTruthy();
		expect(screen.getByRole("button", { name: "Remove Status" })).toBeTruthy();
	});
});
