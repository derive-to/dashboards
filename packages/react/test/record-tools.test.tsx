import type { DrillState } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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
		expect(document.activeElement?.textContent).toContain("Ship export");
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
