import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { type BuilderState, builderState, DashboardsProvider, WidgetBuilder } from "../src/index";
import { client } from "./builder-client";

afterEach(cleanup);

// While the viewer's meta loads, a widget's fields have no labels yet: the builder shows none
// in their place, never the member ids ("task.hours") a person would read as names. (The
// preview's own columns are named by the answer, which this test client names by id.)

const panel = () => document.querySelector(".dd-builder-panel")?.textContent ?? "";

const state = builderState({
	kind: "table",
	title: "Hours",
	queries: {
		main: { kind: "aggregate", source: "task", measures: [{ id: "m1", measure: "task.hours" }] },
	},
});
const keep = (_next: BuilderState): void => {};

it("shows no member id while the meta loads", async () => {
	render(
		<DashboardsProvider
			client={{ ...client([]), meta: () => new Promise<never>(() => {}) }}
			locale="en-US"
		>
			<WidgetBuilder state={state} onStateChange={keep} />
		</DashboardsProvider>,
	);
	await screen.findByText("Measure");
	expect(panel()).not.toContain("task.hours");
});

it("names the field once the meta is there", async () => {
	render(
		<DashboardsProvider client={client([])} locale="en-US">
			<WidgetBuilder state={state} onStateChange={keep} />
		</DashboardsProvider>,
	);
	await screen.findAllByText("Hours logged");
	expect(panel()).toContain("Hours logged");
});
