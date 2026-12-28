import type { DrillBody, DrillState } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import {
	type Components,
	DashboardsProvider,
	DrillPanel,
	ENGLISH,
	type RecordToolsProps,
} from "../src/index";
import { fakeClient } from "./fake";

// What a host draws of a drill's records: tools over the list that narrow it, a value's icon, and
// a field's words. The fake server answers two pages of one record each.

afterEach(cleanup);

const START: DrillState = {
	origin: { kind: "dashboard", dashboardId: "d", widgetId: "w", picks: {} },
	entry: "m1",
	execution: "e",
	path: [],
	view: { by: "items" },
};

function Host() {
	const [state, setState] = useState<DrillState | undefined>(START);
	return (
		<DrillPanel
			state={state}
			title="Tasks"
			onStateChange={(next) => {
				setState(next);
			}}
		/>
	);
}

const client = fakeClient([]);
const show = (components: Partial<Components>) =>
	render(
		<DashboardsProvider client={client} locale="en-US" components={components}>
			<Host />
		</DashboardsProvider>,
	);

/** A search over the records, offered once they are all read, and the full table's button. */
function RecordTools({ view, complete, fields, showFields, children }: RecordToolsProps) {
	const [term, setTerm] = useState("");
	const items = view.items.filter((item) =>
		JSON.stringify(item.values["task.title"]).includes(term),
	);
	return (
		<>
			{complete ? (
				<input
					aria-label="Find"
					value={term}
					onChange={(event) => {
						setTerm(event.target.value);
					}}
				/>
			) : null}
			<button type="button" aria-pressed={fields} onClick={showFields}>
				Columns
			</button>
			{children({ ...view, items }, items.length < view.items.length)}
		</>
	);
}

describe("a host's tools over a drill's records", () => {
	it("know when every record is read, then narrow the list, which says how many it shows", async () => {
		show({ RecordTools });
		await screen.findByText("Fix login");
		expect(screen.queryByLabelText("Find")).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: ENGLISH.showMore }));
		await screen.findByText("Ship export");
		// The list is the same one, so the first new record takes focus as it does without tools.
		await waitFor(() => {
			expect(document.activeElement?.textContent).toContain("Ship export");
		});
		fireEvent.change(screen.getByLabelText("Find"), { target: { value: "Ship" } });
		expect(screen.queryByText("Fix login")).toBeNull();
		expect(screen.getByText(ENGLISH.drillShowing(1, "2"))).toBeTruthy();
	});

	it("draw the records as the full table when they ask", async () => {
		show({ RecordTools });
		await screen.findByText("Fix login");
		fireEvent.click(screen.getByRole("button", { name: "Columns" }));
		expect(await screen.findByRole("columnheader", { name: "Priority" })).toBeTruthy();
		expect(screen.getByRole("button", { name: "Columns" }).getAttribute("aria-pressed")).toBe(
			"true",
		);
	});
});

describe("a search and an order of the whole list", () => {
	const seen: { rows: number; file?: string[] } = { rows: 0 };
	function Finder({ view, find, readAll, children }: RecordToolsProps) {
		seen.rows = view.items.length;
		const save = async () => {
			const ids: string[] = [];
			for await (const page of readAll({ limit: 500 })) ids.push(...page.items.map((i) => i.id));
			seen.file = ids;
		};
		return (
			<>
				<input
					aria-label="Find"
					onChange={(event) => {
						find.set({ ...find, search: event.target.value });
					}}
				/>
				<button type="button" onClick={() => void save()}>
					Save
				</button>
				{children(view, false)}
			</>
		);
	}
	const open = (drills: DrillBody[]) =>
		render(
			<DashboardsProvider
				client={fakeClient([], drills)}
				locale="en-US"
				components={{ RecordTools: Finder }}
			>
				<Host />
			</DashboardsProvider>,
		);

	it("asks the server, keeps the box when nothing is found, and counts only what was found", async () => {
		open([]);
		await screen.findByText("Fix login");
		fireEvent.change(screen.getByLabelText("Find"), { target: { value: " nothing " } });
		await waitFor(() => {
			expect(seen.rows).toBe(0);
		});
		expect(screen.getByLabelText("Find")).toBeTruthy();
		fireEvent.change(screen.getByLabelText("Find"), { target: { value: "Fix" } });
		await screen.findByText("Fix login");
		// The step counts 3 rows: not what a search of them found.
		expect(screen.queryByText(ENGLISH.drillShowing(1, "3"))).toBeNull();
	});

	it("reads every page for a file, as searched, and leaves the list as it was", async () => {
		const drills: DrillBody[] = [];
		open(drills);
		await screen.findByText("Fix login");
		fireEvent.change(screen.getByLabelText("Find"), { target: { value: "Fix" } });
		await waitFor(() => {
			expect(drills.at(-1)?.state.view).toEqual({ by: "items", search: "Fix" });
		});
		await screen.findByText("Fix login");
		fireEvent.click(screen.getByRole("button", { name: "Save" }));
		await waitFor(() => {
			expect(seen.file).toEqual(["t1", "t2"]);
		});
		expect(drills.slice(-2).map((d) => [d.page, d.state.view])).toEqual([
			[{ limit: 500 }, { by: "items", search: "Fix" }],
			[
				{ limit: 500, after: "page-2" },
				{ by: "items", search: "Fix" },
			],
		]);
		expect(seen.rows).toBe(1);
	});

	it("knows a list its last page says was cut is not the whole", async () => {
		const Tools = ({ view, complete, find, children }: RecordToolsProps) => (
			<>
				<button
					type="button"
					onClick={() => {
						find.set({ search: "cut" });
					}}
				>
					Cut
				</button>
				<output>{`${String(complete)} ${String(view.truncated)}`}</output>
				{children(view, false)}
			</>
		);
		render(
			<DashboardsProvider
				client={fakeClient([])}
				locale="en-US"
				components={{ RecordTools: Tools }}
			>
				<Host />
			</DashboardsProvider>,
		);
		await screen.findByText("Fix login");
		fireEvent.click(screen.getByRole("button", { name: "Cut" }));
		await waitFor(() => {
			expect(screen.getByRole("status").textContent).toBe("false undefined");
		});
		fireEvent.click(await screen.findByRole("button", { name: ENGLISH.showMore }));
		await screen.findByText("Ship export");
		expect(screen.getByRole("status").textContent).toBe("false true");
	});
});

describe("a record's fields", () => {
	const RecordTable = (props: RecordToolsProps) => (
		<>
			<button type="button" onClick={props.showFields}>
				Columns
			</button>
			{props.children(props.view, false)}
		</>
	);
	const priority = async (components: Partial<Components>) => {
		show({ RecordTools: RecordTable, ...components });
		await screen.findByText("Fix login");
		fireEvent.click(screen.getByRole("button", { name: "Columns" }));
		await screen.findByRole("columnheader", { name: "Priority" });
		return screen.getAllByRole("cell").map((cell) => cell.innerHTML);
	};

	it("carry the host's icon for a text value, as a tile's table does", async () => {
		const ValueIcon = (props: { dimension: string; value: string }) => (
			<i data-of={props.dimension}>{props.value}!</i>
		);
		const cells = await priority({ ValueIcon });
		expect(cells.filter((cell) => cell.includes("data-of"))).toEqual([
			'<span class="dd-value-icon" aria-hidden="true"><i data-of="task.priority">high!</i></span>high',
		]);
	});

	it("are drawn by the host where it draws them, handed the kit's words", async () => {
		const RecordValue = (props: { member: string; text: string }) => (
			<b>
				{props.member}: {props.text}
			</b>
		);
		expect(await priority({ RecordValue })).toContain("<b>task.priority: high</b>");
	});
});
