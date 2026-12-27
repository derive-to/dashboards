import type { DrillGroupedView, ResultCell, ResultColumn } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Bars } from "../src/drill/Bars";
import { DashboardsProvider } from "../src/index";
import { fakeClient, receipt } from "./fake";

afterEach(cleanup);

// A Breakdown drew its first ten groups, and under a provider with no Other row nothing said
// that there were more: ten rows of 171 over a total of 175.

const calc = (id: string, label: string): ResultColumn => ({
	id,
	role: "calc",
	label,
	type: "int",
	signed: true,
});
const line: ResultColumn = { id: "m1", role: "measure", label: "Actions", type: "int" };

function draw(rows: ResultCell[][], change?: true, status: "complete" | "truncated" = "complete") {
	const view: DrillGroupedView = {
		by: "breakdown",
		member: "action.queue",
		offered: [],
		drill: { answer: "a", closed: [] },
		...(change && { change }),
		answer: {
			columns: [
				{ id: "d1", role: "dimension", label: "Queue", type: "string" },
				line,
				...(change ? [calc("c1", "Before"), calc("c2", "Change")] : []),
			],
			rows,
			status,
			receipt,
		},
	};
	render(
		<DashboardsProvider client={fakeClient([])} locale="en-US">
			<Bars view={view} entry="m1" onOpen={() => {}} />
		</DashboardsProvider>,
	);
}

const groups = (count: number, ...rest: ResultCell[]) =>
	Array.from({ length: count }, (_, i): ResultCell[] => [`Queue ${i + 1}`, count - i, ...rest]);
const names = (selector: string) =>
	[...document.querySelectorAll(selector)].map((name) => name.textContent.trim());
const drawnNames = () => names(".dd-drill-bar-name");

describe("a Breakdown of many groups", () => {
	it("draws the first ten, and the rest behind a button that folds them back", () => {
		draw(groups(11));
		expect(drawnNames()).toHaveLength(10);
		fireEvent.click(screen.getByRole("button", { name: "Show 1 more of 11 rows" }));
		expect(drawnNames()).toHaveLength(11);
		// Reading goes on where it stopped.
		expect(document.activeElement?.textContent).toContain("Queue 11");
		fireEvent.click(screen.getByRole("button", { name: "Show the first 10 rows only" }));
		expect(drawnNames()).toHaveLength(10);
	});

	it("keeps Other in sight, under the button", () => {
		draw([...groups(12), [{ mark: "other" }, 40]]);
		expect(drawnNames().at(-1)).toBe("Other");
		expect(drawnNames()).toHaveLength(11);
	});

	it("has no button when every group is drawn", () => {
		draw(groups(10));
		expect(drawnNames()).toHaveLength(10);
		expect(screen.queryByRole("button", { name: /more|first/u })).toBeNull();
	});

	it("says it leaves groups out when it has no Other, once all it holds are drawn", () => {
		draw(groups(50), undefined, "truncated");
		const note = () => screen.queryByText("Showing the first 50 rows");
		expect(note()).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: "Show 40 more of 50 rows" }));
		expect(note()).not.toBeNull();
	});

	it("does the same for the change against a comparison", () => {
		draw(groups(11, 1, 2), true);
		const rows = () => names(".dd-drill-change tbody th");
		expect(rows()).toHaveLength(10);
		fireEvent.click(screen.getByRole("button", { name: "Show 1 more of 11 rows" }));
		expect(rows()).toHaveLength(11);
	});
});
