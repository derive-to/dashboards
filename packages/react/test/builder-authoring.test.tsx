import type { MetaResponse, WireQuery } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { type DashboardsClient, DashboardsProvider, WidgetBuilder } from "../src/index";
import { client } from "./builder-client";
import { META } from "./fixtures";

afterEach(cleanup);
const noop = (): void => {};

/** The fixture's tasks with a number field to filter by. */
const WITH_ESTIMATE: MetaResponse = {
	sources: META.sources.map((s) =>
		s.name === "task"
			? {
					...s,
					dimensions: [...s.dimensions, { id: "task.estimate", label: "Estimate", type: "number" }],
				}
			: s,
	),
};

/** The builder with the first measure picked; `runs` collects every query the preview sent. */
async function started(runs: WireQuery[]) {
	const base: DashboardsClient = { ...client(runs), meta: () => Promise.resolve(WITH_ESTIMATE) };
	render(
		<DashboardsProvider client={base} locale="en-US">
			<WidgetBuilder onSave={noop} onCancel={noop} />
		</DashboardsProvider>,
	);
	const search = await screen.findByRole("combobox");
	await screen.findByText("Tasks");
	fireEvent.keyDown(search, { key: "Enter" });
	await expect.poll(() => runs.length).toBeGreaterThan(0);
}

/** Opens a folded section of the panel by its title. */
const openSection = (title: RegExp) => {
	fireEvent.click(screen.getByRole("button", { name: title, expanded: false }));
};

describe("the builder's time", () => {
	it("offers every grain, and a rolling custom range of complete units", async () => {
		const runs: WireQuery[] = [];
		await started(runs);
		openSection(/^Over time/u);
		expect(screen.getByRole("option", { name: "Whole period", selected: true })).toBeTruthy();
		for (const g of ["hour", "quarter", "year"])
			expect(screen.getByRole("option", { name: new RegExp(`^${g}$`, "iu") })).toBeTruthy();
		fireEvent.change(screen.getByRole("combobox", { name: "Group dates by" }), {
			target: { value: "quarter" },
		});
		await expect.poll(() => runs.at(-1)?.time?.grain).toBe("quarter");
		fireEvent.click(screen.getByRole("button", { name: "Custom" }));
		fireEvent.change(screen.getByRole("combobox", { name: "Unit" }), {
			target: { value: "week" },
		});
		fireEvent.change(screen.getByRole("spinbutton", { name: "Last" }), { target: { value: "12" } });
		fireEvent.click(screen.getByRole("checkbox", { name: "Including this week so far" }));
		await expect
			.poll(() => runs.at(-1)?.time?.range)
			.toEqual({ last: 12, unit: "week", includeCurrent: false });
	});

	it("sets the grain a quick range reads best at, when time is broken down", async () => {
		const runs: WireQuery[] = [];
		await started(runs);
		openSection(/^Over time/u);
		fireEvent.change(screen.getByRole("combobox", { name: "Group dates by" }), {
			target: { value: "day" },
		});
		fireEvent.click(screen.getByRole("button", { name: "Last 12 months" }));
		await expect.poll(() => runs.at(-1)?.time?.grain).toBe("month");
		expect(runs.at(-1)?.time?.range).toEqual({ last: 12, unit: "month", includeCurrent: true });
	});

	it("takes fixed days with both ends included, and refuses an end before the start", async () => {
		const runs: WireQuery[] = [];
		await started(runs);
		openSection(/^Over time/u);
		fireEvent.click(screen.getByRole("button", { name: "Custom" }));
		fireEvent.click(screen.getByRole("button", { name: "Between dates" }));
		const [from, to] = [screen.getByLabelText("Between dates"), screen.getByLabelText("to")];
		fireEvent.change(from, { target: { value: "2026-10-01" } });
		fireEvent.change(to, { target: { value: "2026-10-31" } });
		await expect
			.poll(() => runs.at(-1)?.time?.range)
			.toEqual({ from: "2026-10-01", to: "2026-11-01" });
		fireEvent.change(to, { target: { value: "2026-09-01" } });
		expect(screen.getByText("The end is before the start.")).toBeTruthy();
		expect(runs.at(-1)?.time?.range).toEqual({ from: "2026-10-01", to: "2026-11-01" });
	});
});

/** Opens + Add in Filters and picks a field. */
async function filterOn(label: string, add = "+ Add") {
	const adds = screen.getAllByRole("button", { name: add });
	const button = add === "+ Add" ? adds[2] : adds[0];
	if (button === undefined) throw new Error(`No ${add}.`);
	fireEvent.click(button);
	fireEvent.mouseDown(await screen.findByText(label));
}

describe("the builder's filters", () => {
	it("filters a number field between two values", async () => {
		const runs: WireQuery[] = [];
		await started(runs);
		await filterOn("Estimate");
		expect(screen.queryByRole("button", { name: "contains" })).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: "between" }));
		const add = screen.getByRole("button", { name: "Add filter" });
		fireEvent.change(screen.getByRole("spinbutton", { name: "Value" }), { target: { value: "2" } });
		expect((add as HTMLButtonElement).disabled).toBe(true);
		fireEvent.change(screen.getByRole("spinbutton", { name: "to" }), { target: { value: "8" } });
		fireEvent.click(add);
		await expect
			.poll(() => runs.at(-1)?.filters)
			.toEqual({ all: [{ member: "task.estimate", op: "between", values: [2, 8] }] });
		expect(screen.getByText("between 2 and 8")).toBeTruthy();
	});

	it("filters text by contains, and groups conditions matching any of them", async () => {
		const runs: WireQuery[] = [];
		await started(runs);
		await filterOn("Status");
		fireEvent.click(screen.getByRole("button", { name: "contains" }));
		fireEvent.change(screen.getByRole("textbox", { name: "Value" }), { target: { value: "do" } });
		fireEvent.click(screen.getByRole("button", { name: "Add filter" }));
		await filterOn("Estimate", "+ Group");
		fireEvent.click(screen.getByRole("button", { name: "is empty" }));
		fireEvent.click(screen.getByRole("button", { name: "Add filter" }));
		await expect
			.poll(() => runs.at(-1)?.filters)
			.toEqual({
				all: [
					{ member: "task.status", op: "contains", values: ["do"] },
					{ any: [{ member: "task.estimate", op: "notSet", values: [] }] },
				],
			});
		fireEvent.click(screen.getByRole("button", { name: "none" }));
		await expect
			.poll(() => JSON.stringify(runs.at(-1)?.filters))
			.toContain('"not":{"any":[{"member":"task.estimate","op":"notSet"');
	});
});
