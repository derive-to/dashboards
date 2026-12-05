import type { Control, Picks } from "@derive-to/dashboards-core";
import { render, screen } from "@testing-library/react";
import { useState } from "react";
import {
	type Components,
	DashboardsProvider,
	FilterBar,
	type FilterBarOptions,
} from "../src/index";
import { fakeClient } from "./fake";

export const list = (
	id: string,
	label: string,
	values: string[],
	more: Partial<Control> = {},
): Control =>
	({
		id,
		label,
		kind: "filter",
		member: `task.${id}`,
		ops: ["equals", "in", "notEquals", "notIn", "set", "notSet"],
		values,
		multi: true,
		...more,
	}) as Control;

export const CONTROLS: Control[] = [
	{
		id: "range",
		label: "Created",
		kind: "date_range",
		presets: [{ last: 7, unit: "day", includeCurrent: true }],
	},
	list("status", "Status", ["todo", "review", "done"]),
	list("priority", "Priority", ["low", "high"]),
	list("team", "Team", ["design", "growth"], { multi: false }),
	list("project", "Project", ["alpha", "beta"]),
	{
		id: "hours",
		label: "Hours",
		kind: "filter",
		member: "task.hours",
		ops: ["between", "gte", "lt"],
		multi: false,
	},
];

/** The bar with its picks in state, as a dashboard holds them; `seen` gets every change. */
function Bar({ seen, initial, ...options }: FilterBarOptions & { seen: Picks[]; initial: Picks }) {
	const [picks, setPicks] = useState<Picks>(initial);
	return (
		<FilterBar
			controls={CONTROLS}
			picks={picks}
			onChange={(next) => {
				seen.push(next);
				setPicks(next);
			}}
			{...options}
		/>
	);
}

export function draw(
	options: FilterBarOptions = {},
	initial: Picks = {},
	components: Partial<Components> = {},
) {
	const seen: Picks[] = [];
	render(
		<DashboardsProvider client={fakeClient([])} locale="en-US" components={components}>
			<Bar seen={seen} initial={initial} {...options} />
		</DashboardsProvider>,
	);
	return seen;
}

export const option = (name: string) =>
	screen.findByRole("option", { name: new RegExp(name, "u") });

/** A phone-sized screen, as the bar's media query sees it. */
export const phone = (query: string) => ({
	matches: query.includes("max-width"),
	addEventListener: () => null,
	removeEventListener: () => null,
});
