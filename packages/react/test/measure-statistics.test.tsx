import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BuilderState } from "../src/builder/base";
import { setStatistic } from "../src/builder/entries";
import type { Meta } from "../src/builder/labels";
import { measureOptions } from "../src/builder/options";
import { Picker } from "../src/builder/Picker";
import { createDashboardsClient, DashboardsProvider } from "../src/index";

// The statistics of one quantity are one row of the picker, and one menu on the measure.

afterEach(cleanup);

const statistic = (name: string, label: string, word: string) => ({
	id: `ticket.${name}`,
	label: `${word} ${label}`,
	type: "number" as const,
	quantity: { label, statistic: word },
});

const META: Meta = {
	sources: [
		{
			name: "ticket",
			label: "Tickets",
			measures: [
				{ id: "ticket.count", label: "Tickets", type: "int", aggregate: "count" },
				statistic("wait_avg", "Wait", "Average"),
				statistic("wait_median", "Wait", "Median"),
				statistic("wait_p90", "Wait", "P90"),
				// A quantity with one statistic is that measure, named as it is.
				statistic("score_avg", "Score", "Average"),
			],
			dimensions: [],
			joins: [],
		},
	],
};

const client = createDashboardsClient({ fetch: () => Promise.reject(new Error("unused")) });

describe("the statistics of one quantity", () => {
	it("are one row, named for the quantity, that picks its first statistic", () => {
		const rows = measureOptions(META).map((o) => [o.id, o.label]);
		expect(rows).toEqual([
			["ticket.count", "Tickets"],
			["ticket.wait_avg", "Wait"],
			["ticket.score_avg", "Average Score"],
		]);
	});

	it("show and pick the statistic a search names", () => {
		const onPick = vi.fn<(id: string) => void>();
		const { getByRole, getAllByRole } = render(
			<DashboardsProvider client={client}>
				<Picker options={measureOptions(META)} placeholder="Search" onPick={onPick} autoFocus />
			</DashboardsProvider>,
		);
		const box = getByRole("combobox");
		fireEvent.change(box, { target: { value: "wait" } });
		expect(getAllByRole("option").map((o) => o.textContent)).toEqual(["Wait"]);
		fireEvent.change(box, { target: { value: "median wait" } });
		expect(getAllByRole("option").map((o) => o.textContent)).toEqual(["Median Wait"]);
		fireEvent.keyDown(box, { key: "Enter" });
		expect(onPick).toHaveBeenCalledWith("ticket.wait_median");
	});

	it("change in place on the measure: its id, name and filter stay", () => {
		const start: BuilderState = {
			title: "",
			titleSet: false,
			kind: "number",
			kindSet: false,
			query: {
				kind: "aggregate",
				source: "ticket",
				measures: [{ id: "wait", measure: "ticket.wait_avg", label: "Wait" }],
			},
		};
		const changed = setStatistic(META, start, "wait", "ticket.wait_p90");
		expect(changed.query?.measures).toEqual([
			{ id: "wait", measure: "ticket.wait_p90", label: "Wait" },
		]);
		// Another quantity's measure is no statistic of this one.
		expect(setStatistic(META, start, "wait", "ticket.score_avg").query?.measures[0]?.measure).toBe(
			"ticket.wait_avg",
		);
	});
});
