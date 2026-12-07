import type { DrillAnswer, DrillBody, DrillState } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { DashboardsProvider, DrillPanel } from "../src/index";
import { fakeClient, receipt } from "./fake";

afterEach(cleanup);

const ON = { ok: true } as const;
const summary: NonNullable<DrillAnswer["summary"]> = {
	value: 7,
	itemCount: 7,
	semantics: "ratio",
	can: { breakdown: ON, trend: ON, items: ON, explanation: ON },
	offered: [{ id: "deal.owner", label: "Owner" }],
	receipt,
};

/** What the fake server answers, by the view asked. */
function answer(body: DrillBody): DrillAnswer {
	const { view } = body.state;
	const base = { summary, path: [], state: body.state };
	if (view.by === "explanation")
		return {
			...base,
			view: {
				by: "explanation",
				operands: [
					{
						entry: "m2",
						scope: "row",
						label: "Won",
						value: 3,
						can: ON,
						state: { ...body.state, entry: "m2", view: { by: "breakdown" } },
					},
					{
						entry: "m3",
						scope: "total",
						label: "Win rate",
						value: 0.327,
						column: {
							id: "m3",
							role: "measure",
							label: "Win rate",
							type: "float",
							format: "percent",
							fraction: true,
						},
						can: { ok: false, code: "RATIO_NOT_ROWS", reason: "Not rows." },
					},
				],
			},
		};
	if (view.by === "items")
		return {
			...base,
			view: {
				by: "items",
				source: "deal",
				columns: [
					{ member: "deal.name", label: "Name", type: "string" },
					{ member: "deal.dd_flag_rate", label: "Won", type: "boolean" },
				],
				// Under "Only Won", the server lists only the rows the numerator counts.
				items: [
					{
						source: "deal",
						id: "d1",
						values: { "deal.name": "Acme renewal", "deal.dd_flag_rate": true },
					},
					...(view.numerator === true
						? []
						: [
								{
									source: "deal",
									id: "d2",
									values: { "deal.name": "Globex pilot", "deal.dd_flag_rate": false },
								},
							]),
				],
				sort: "records",
				title: "deal.name",
				numerator: {
					label: "Won",
					count: 1,
					flag: "deal.dd_flag_rate",
					...(view.numerator === true ? { only: true } : {}),
				},
			},
		};
	return {
		...base,
		view: {
			by: "breakdown",
			member: "deal.owner",
			offered: [{ id: "deal.owner", label: "Owner" }],
			drill: { answer: "a", closed: [{ row: 0, code: "OTHER_CUT", reason: "" }] },
			searchable: true,
			change: true,
			answer: {
				columns: [
					{ id: "d1", role: "dimension", label: "Owner", type: "string", member: "deal.owner" },
					{ id: "m1", role: "measure", label: "Deals", type: "int" },
					{ id: "c1", role: "calc", label: "Before", type: "int", signed: true },
					{ id: "c2", role: "calc", label: "Change", type: "int", signed: true },
				],
				rows: [["Ada", 9, 3, 6]],
				status: "complete",
				receipt,
			},
		},
	};
}

/** The panel over a fake server, its state kept as a host would; `asked` collects each request. */
function Host({ start }: { start: DrillState }) {
	const [state, setState] = useState<DrillState | undefined>(start);
	return (
		<DrillPanel
			state={state}
			title="Win rate"
			onStateChange={(next) => {
				setState(next);
			}}
		/>
	);
}

function show(view: DrillState["view"], entry = "m1") {
	const asked: DrillBody[] = [];
	const client = {
		...fakeClient([]),
		drill: (body: DrillBody) => {
			asked.push(body);
			return Promise.resolve(answer(body));
		},
	};
	const start: DrillState = {
		origin: { kind: "dashboard", dashboardId: "d", widgetId: "w", picks: {} },
		entry,
		execution: "e",
		path: [],
		view,
	};
	render(
		<DashboardsProvider client={client} locale="en-US">
			<Host start={start} />
		</DashboardsProvider>,
	);
	return asked;
}

describe("the panel's controls", () => {
	it("draws a Breakdown of the change, and searches a field with more values than it draws", async () => {
		const asked = show({ by: "breakdown", member: "deal.owner" });
		// The row reads now, before and the change, each in its own column.
		await screen.findByText("Ada");
		const cells = [...document.querySelectorAll(".dd-drill-cell")].map((c) => c.textContent);
		expect(cells).toEqual(["9", "3", "+6"]);
		// The search is a button until it is wanted: it opens a field, with focus in it.
		fireEvent.click(screen.getByRole("button", { name: "Search" }));
		const field = screen.getByRole("searchbox", { name: "Search" });
		expect(document.activeElement).toBe(field);
		fireEvent.change(field, { target: { value: "ad" } });
		await expect
			.poll(() => asked.at(-1)?.state.view)
			.toEqual({ by: "breakdown", member: "deal.owner", search: "ad" });
	});

	it("clears a search on Escape, then shuts its field, and only then lets Escape close the panel", async () => {
		show({ by: "breakdown", member: "deal.owner" });
		await screen.findByText("Ada");
		fireEvent.click(screen.getByRole("button", { name: "Search" }));
		const field = screen.getByRole("searchbox", { name: "Search" });
		fireEvent.change(field, { target: { value: "ad" } });
		// Each is prevented: a modal dialog closes on an Escape that nothing prevented.
		expect(fireEvent.keyDown(field, { key: "Escape" })).toBe(false);
		expect(screen.getByRole<HTMLInputElement>("searchbox", { name: "Search" }).value).toBe("");
		expect(fireEvent.keyDown(field, { key: "Escape" })).toBe(false);
		expect(screen.queryByRole("searchbox")).toBeNull();
		// Focus is back on the button the field came from.
		expect(document.activeElement).toBe(screen.getByRole("button", { name: "Search" }));
	});

	it("leaves Escape to a control inside that took it (a host's open list), then closes on the next", async () => {
		show({ by: "breakdown", member: "deal.owner" });
		await screen.findByText("Ada");
		const search = screen.getByRole("button", { name: "Search" });
		// A host's list takes Escape before it bubbles: Radix and the like prevent it.
		const takes = (event: Event) => {
			event.preventDefault();
		};
		search.addEventListener("keydown", takes);
		fireEvent.keyDown(search, { key: "Escape" });
		expect(screen.getByRole("button", { name: "Search" })).toBe(search);
		search.removeEventListener("keydown", takes);
		fireEvent.keyDown(search, { key: "Escape" });
		expect(screen.queryByRole("button", { name: "Search" })).toBeNull();
	});

	it("marks a ratio's rows its numerator counts, and lists only those on request", async () => {
		const asked = show({ by: "items" });
		expect(await screen.findByText("Won")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Only Won (1)" }));
		await expect.poll(() => asked.at(-1)?.state.view).toEqual({ by: "items", numerator: true });
		// The list is now the numerator's rows, so its count is theirs.
		expect(await screen.findByText(/Showing 1 of 1 ·/u)).toBeTruthy();
	});

	it("writes each part of a formula as its own column writes it: a rate as a percent", async () => {
		show({ by: "explanation" }, "c1");
		await screen.findByRole("button", { name: /Won/u });
		const values = [...document.querySelectorAll(".dd-drill-operands strong")].map(
			(value) => value.textContent,
		);
		// A count as it is, and a rate as the header writes one in full: not the fraction it is stored as.
		expect(values).toEqual(["3", "32.7%"]);
	});

	it("opens each part of a formula as its own drill", async () => {
		const asked = show({ by: "explanation" }, "c1");
		fireEvent.click(await screen.findByRole("button", { name: /Won/u }));
		await expect.poll(() => asked.at(-1)?.state.entry).toBe("m2");
	});
});
