import type { WireQuery } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import {
	type BuilderState,
	builderState,
	builtWidget,
	DashboardsProvider,
	WidgetBuilder,
} from "../src/index";
import { client } from "./builder-client";

afterEach(cleanup);

// A host that holds the builder's state: it sees every change, can change the widget itself
// (an address, an undo, an agent), saves with its own button, and filters in its own words.

/** A builder whose state the host holds, with what it saw; the host can set a parameter. */
function Held({ seen, filters }: { seen: BuilderState[]; filters?: boolean }) {
	const [state, setState] = useState(() => builderState());
	const hold = (next: BuilderState) => {
		seen.push(next);
		setState(next);
	};
	const scope = () => {
		if (state.query === undefined) return;
		hold({ ...state, query: { ...state.query, params: { where: "open cases" } } });
	};
	return (
		<>
			<button type="button" onClick={scope}>
				Host filter
			</button>
			<WidgetBuilder
				state={state}
				onStateChange={hold}
				{...(filters === true ? { filters: <p>The host's filters</p> } : {})}
			/>
		</>
	);
}

function open(filters?: boolean) {
	const runs: WireQuery[] = [];
	const seen: BuilderState[] = [];
	render(
		<DashboardsProvider client={client(runs)} locale="en-US">
			<Held seen={seen} {...(filters === undefined ? {} : { filters })} />
		</DashboardsProvider>,
	);
	return { runs, seen };
}

function must<T>(value: T | undefined): T {
	if (value === undefined) throw new Error("Expected a value.");
	return value;
}

async function pick(text: string) {
	const search = await screen.findByRole("combobox");
	await screen.findByText("Hours logged");
	fireEvent.change(search, { target: { value: text } });
	fireEvent.keyDown(search, { key: "Enter" });
}

describe("a builder whose state the host holds", () => {
	it("hands each change to the host, and the state is the widget it saves", async () => {
		const { seen } = open();
		await pick("hours");
		const last = must(seen.at(-1));
		expect(last.query?.measures.map((m) => m.measure)).toEqual(["task.hours"]);
		expect(builtWidget(last)?.queries.main).toEqual(last.query);
	});

	it("has no Save or Cancel of its own when the host gives none", async () => {
		open();
		await pick("hours");
		expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
		expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
	});

	it("previews with what the host sets on the query", async () => {
		const { runs } = open();
		await pick("hours");
		await waitFor(() => {
			expect(runs.length).toBeGreaterThan(0);
		});
		fireEvent.click(screen.getByRole("button", { name: "Host filter" }));
		await waitFor(() => {
			expect(runs.at(-1)?.params).toEqual({ where: "open cases" });
		});
	});

	it("draws the host's filters in place of its own Filters section", async () => {
		open(true);
		await pick("hours");
		expect(screen.getByText("The host's filters")).toBeTruthy();
		expect(screen.queryByText("Filters")).toBeNull();
	});
});
