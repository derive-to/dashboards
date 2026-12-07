import type { WireQuery } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { parseFormula } from "../src/builder/formula-parse";
import { DashboardsProvider, WidgetBuilder } from "../src/index";
import { client } from "./builder-client";

afterEach(cleanup);

const NAMES = [
	{ id: "hours", label: "Hours" },
	{ id: "logged", label: "Hours logged" },
	{ id: "count", label: "Tasks" },
];

describe("reading a formula", () => {
	it("reads names without case, longest first, with the usual precedence", () => {
		expect(parseFormula("hours logged / (Tasks - 1) * 2", NAMES)).toEqual({
			ok: true,
			formula: {
				op: "*",
				args: [
					{
						op: "/",
						args: [{ ref: "logged" }, { op: "-", args: [{ ref: "count" }, { lit: 1 }] }],
					},
					{ lit: 2 },
				],
			},
			uses: ["logged", "count"],
		});
		expect(parseFormula("abs(-Hours)", NAMES)).toMatchObject({
			ok: true,
			formula: { op: "abs", args: [{ op: "-", args: [{ lit: 0 }, { ref: "hours" }] }] },
		});
	});

	it.each([
		["", { kind: "empty" }],
		["Hours / Revenue", { kind: "unknown", at: 9, text: "Revenue" }],
		["(Hours", { kind: "unclosed", at: 1 }],
		["Hours / Tasks)", { kind: "unopened", at: 14 }],
		["Hours /", { kind: "expected", at: 8 }],
		["Hours Tasks", { kind: "expected", at: 7 }],
	])("says what is wrong with %j, and where", (text, problem) => {
		expect(parseFormula(text, NAMES)).toEqual({ ok: false, problem });
	});
});

describe("a formula in the builder", () => {
	it("is checked as you type and added as a calculation of the widget's measures", async () => {
		const runs: WireQuery[] = [];
		render(
			<DashboardsProvider client={client(runs)} locale="en-US">
				<WidgetBuilder onSave={() => {}} onCancel={() => {}} />
			</DashboardsProvider>,
		);
		const search = await screen.findByRole("combobox");
		await screen.findByText("Tasks");
		fireEvent.keyDown(search, { key: "Enter" });
		fireEvent.click(screen.getByRole("button", { name: /^Calculations/u, expanded: false }));
		fireEvent.click(screen.getByRole("button", { name: "Formula" }));
		const formula = screen.getByRole("textbox", { name: "Formula" });
		// It opens on its name, the first thing to write.
		expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Name" }));
		fireEvent.change(formula, { target: { value: "Tasks / (2" } });
		expect(screen.getByText("The bracket at character 9 is never closed.")).toBeTruthy();
		fireEvent.change(formula, { target: { value: "Tasks / 2" } });
		expect(screen.getByText("Uses Tasks")).toBeTruthy();
		const add = screen.getByRole<HTMLButtonElement>("button", { name: "Add calculation" });
		expect(add.disabled).toBe(true);
		fireEvent.change(screen.getByRole("textbox", { name: "Name" }), { target: { value: "Half" } });
		fireEvent.click(add);
		await expect
			.poll(() => runs.at(-1)?.calc)
			.toEqual([
				{ id: "c1", formula: { op: "/", args: [{ ref: "m1" }, { lit: 2 }] }, label: "Half" },
			]);
	});
});
