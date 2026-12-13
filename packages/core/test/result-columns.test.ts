import { describe, expect, it } from "vitest";
import {
	defineModel,
	type FormulaNode,
	type MeasureAlias,
	memberLabel,
	numberWriters,
	resultColumns,
	roleOf,
	shareOf,
} from "../src/index";

const model = defineModel({
	version: 1,
	tenant: { keys: ["org"] },
	sources: {
		person: {
			table: "person",
			in: "main",
			key: ["id"],
			tenant: { columns: { org: "org_id" } },
			policy: "all",
			measures: {},
			dimensions: {
				name: { kind: "string", column: "name", collation: "binary", values: "lookup" },
				team: {
					kind: "string",
					column: "team",
					collation: "binary",
					values: ["Blue", "Green", "Red"],
				},
			},
		},
		task: {
			table: "task",
			in: "main",
			key: ["id"],
			tenant: { columns: { org: "org_id" } },
			policy: "all",
			joins: {
				assignee: { to: "person", on: [["assignee_id", "id"]], relationship: "many_to_one" },
			},
			measures: {
				count: { kind: "count", merge: "sum" },
				hours: { kind: "sum", of: "hours", numeric: { scale: 2, stored: "decimal" }, merge: "sum" },
				seats: { kind: "sum", of: "seats", numeric: { scale: 0, stored: "decimal" }, merge: "sum" },
				avgSeats: {
					kind: "avg",
					of: "seats",
					numeric: { scale: 0, stored: "decimal" },
					merge: "none",
				},
				p90: { kind: "percentile", of: "hours", p: 90, merge: "none" },
				wait: { kind: "percentile", of: "wait_seconds", p: 50, merge: "none", format: "duration" },
				cycle: {
					kind: "percentile",
					of: { elapsed: { start: "createdAt", end: "closedAt" } },
					p: 50,
					merge: "none",
				},
				spend: {
					kind: "sum",
					of: "cents",
					numeric: { scale: 2, stored: "minor_units" },
					unit: "USD",
					label: "Spend",
					merge: "sum",
				},
			},
			dimensions: {
				createdAt: { kind: "time", column: "created_at", storage: "timestamptz" },
				closedAt: { kind: "time", column: "closed_at", storage: "timestamptz" },
				done: { kind: "boolean", column: "done" },
			},
		},
	},
});

describe("result columns", () => {
	it("writes a fixed amount at the model scale unless its query chooses a precision", () => {
		const write = numberWriters()("en-US");
		const task = model.sources.task;
		for (const kind of ["sum", "min", "max"] as const) {
			for (let scale = 1; scale <= 38; scale += 1) {
				const charge = {
					kind,
					of: "debit",
					format: "fixed",
					unit: "USD",
					merge: kind,
					numeric: { scale, stored: "decimal" },
				} as const;
				const scoped = {
					...model,
					sources: { ...model.sources, task: { ...task, measures: { charge } } },
				};
				const [amount = {}, whole] = resultColumns(scoped, {
					kind: "aggregate",
					source: "task",
					measures: [
						{ id: "m1", measure: "task.charge" },
						{ id: "m2", measure: "task.charge", places: 0 },
					],
				});
				const cell = { v: `0.${"0".repeat(scale - 1)}1` };
				expect(amount).toMatchObject({ places: scale });
				expect(write.text(cell, amount)).toBe(`$${cell.v}`);
				expect(whole?.places).toEqual(0);
			}
		}
	});

	it("carry a measure's duration format, so its seconds read as days or hours", () => {
		const [wait] = resultColumns(model, {
			kind: "aggregate",
			source: "task",
			measures: [{ id: "m1", measure: "task.wait" }],
		});
		expect(wait).toMatchObject({ format: "duration", type: "float" });
		expect(wait?.unit).toBeUndefined();
	});

	it("carry the places and the unit a person asked an entry to be written with, a calc of it too", () => {
		const columns = resultColumns(model, {
			kind: "aggregate",
			source: "task",
			measures: [{ id: "m1", measure: "task.wait", places: 1, durationUnit: "hour" }],
			calc: [{ id: "c1", formula: { ref: "m1" } }],
		});
		expect(columns[0]).toMatchObject({ places: 1, durationUnit: "hour" });
		expect(columns[1]).toMatchObject({ format: "duration", places: 1, durationUnit: "hour" });
	});

	it("read a measure over an elapsed as a duration in the microseconds it counts", () => {
		const [cycle] = resultColumns(model, {
			kind: "aggregate",
			source: "task",
			measures: [{ id: "m1", measure: "task.cycle" }],
		});
		expect(cycle).toMatchObject({ format: "duration", unit: "microsecond" });
	});

	it("label and type each column from the model, in row order", () => {
		const columns = resultColumns(model, {
			kind: "aggregate",
			source: "task",
			measures: [
				{ id: "m1", measure: "task.count" },
				{ id: "m2", measure: "task.spend" },
				{ id: "m3", measure: "task.hours", label: "Logged" },
			],
			dimensions: [
				{ id: "d1", member: "task.assignee.name" },
				{ id: "d2", member: "task.done" },
			],
			time: {
				dimension: "task.createdAt",
				grain: "month",
				range: { last: 3, unit: "month", includeCurrent: true },
			},
		});
		expect(columns).toEqual([
			{
				id: "t",
				role: "time",
				label: "Month",
				type: "time",
				member: "task.createdAt",
				grain: "month",
			},
			{
				id: "d1",
				role: "dimension",
				label: "Assignee",
				type: "string",
				member: "task.assignee.name",
			},
			{ id: "d2", role: "dimension", label: "Done", type: "boolean", member: "task.done" },
			{ id: "m1", role: "measure", label: "Count", type: "int", additive: true },
			{
				id: "m2",
				role: "measure",
				label: "Spend",
				type: "decimal",
				unit: "USD",
				additive: true,
			},
			{ id: "m3", role: "measure", label: "Logged", type: "decimal", additive: true },
		]);
	});

	it("say what each column is, so no reader tells a measure from a group by its id", () => {
		const columns = resultColumns(model, {
			kind: "aggregate",
			source: "task",
			measures: [{ id: "m1", measure: "task.count" }],
			dimensions: [{ id: "d1", member: "task.done" }],
			time: {
				dimension: "task.createdAt",
				grain: "week",
				range: { last: 4, unit: "week", includeCurrent: true },
			},
			calc: [{ id: "c1", formula: { ref: "m1", of: "total" } }],
		});
		expect(columns.map((c) => [c.id, c.role])).toEqual([
			["t", "time"],
			["d1", "dimension"],
			["m1", "measure"],
			["c1", "calc"],
		]);
	});

	it("are read by role, and one with no role (an answer made a release back) by what its id names", () => {
		expect(roleOf({ id: "m1", role: "calc" })).toBe("calc");
		expect(["t", "d2", "m1", "c3"].map((id) => roleOf({ id }))).toEqual([
			"time",
			"dimension",
			"measure",
			"calc",
		]);
	});

	it("carry the values a field declares in the model, in its order; none for a lookup or a free field", () => {
		const [team, name, done] = resultColumns(model, {
			kind: "aggregate",
			source: "task",
			measures: [{ id: "m1", measure: "task.count" }],
			dimensions: [
				{ id: "d1", member: "task.assignee.team" },
				{ id: "d2", member: "task.assignee.name" },
				{ id: "d3", member: "task.done" },
			],
		});
		expect(team?.values).toEqual(["Blue", "Green", "Red"]);
		expect(name).not.toHaveProperty("values");
		expect(done).not.toHaveProperty("values");
	});

	it("name a group's column by the entry's own label, where the query gives it one", () => {
		const [named, own] = resultColumns(model, {
			kind: "aggregate",
			source: "task",
			measures: [{ id: "m1", measure: "task.count" }],
			dimensions: [
				{ id: "d1", member: "task.assignee.team", label: "Squad" },
				{ id: "d2", member: "task.assignee.name" },
			],
		});
		expect(named).toMatchObject({ id: "d1", label: "Squad" });
		expect(own?.label).not.toBe("Squad");
	});

	it("name each column by its field when two reach through the same join", () => {
		const columns = resultColumns(model, {
			kind: "aggregate",
			source: "task",
			measures: [{ id: "m1", measure: "task.count" }],
			dimensions: [
				{ id: "d1", member: "task.assignee.name" },
				{ id: "d2", member: "task.assignee.team" },
			],
		});
		expect(columns.map((c) => c.label)).toEqual(["Assignee name", "Assignee team", "Count"]);
	});

	it("make a calc exact only when every operand is exact", () => {
		const columns = resultColumns(model, {
			kind: "aggregate",
			source: "task",
			measures: [
				{ id: "m1", measure: "task.hours" },
				{ id: "m2", measure: "task.count" },
				{ id: "m3", measure: "task.p90" },
			],
			calc: [
				{ id: "c1", formula: { op: "/", args: [{ ref: "m1" }, { ref: "m2" }] } },
				{ id: "c2", formula: { op: "-", args: [{ ref: "m3" }, { lit: 1 }] } },
				{ id: "c3", formula: { op: "*", args: [{ ref: "c1" }, { ref: "c2" }] } },
			],
		});
		expect(columns.slice(3).map((c) => c.type)).toEqual(["decimal", "float", "float"]);
	});

	it("label a calc, and carry its format and the one unit its measures share", () => {
		const columns = resultColumns(model, {
			kind: "aggregate",
			source: "task",
			measures: [
				{ id: "m1", measure: "task.spend" },
				{ id: "m2", measure: "task.count" },
			],
			calc: [
				{ id: "c1", formula: shareOf("m1"), format: "percent", label: "Share of spend" },
				{
					id: "c2",
					formula: { op: "/", args: [{ ref: "m1" }, { ref: "m2" }] },
					format: "currency",
				},
				{ id: "c3", formula: { ref: "m2" } },
			],
		});
		const calc = { role: "calc", type: "decimal" };
		expect(columns.slice(2)).toEqual([
			{ ...calc, id: "c1", label: "Share of spend", format: "percent", additive: true },
			{ ...calc, id: "c2", label: "Calc 2", format: "currency", unit: "USD", additive: false },
			{ ...calc, id: "c3", label: "Calc 3", additive: true },
		]);
	});

	it("read a typed formula with no format by its shape: a ratio of like entries is a percent", () => {
		const ratio = (a: MeasureAlias, b: MeasureAlias): FormulaNode => ({
			op: "/",
			args: [{ ref: a }, { ref: b }],
		});
		const columns = resultColumns(model, {
			kind: "aggregate",
			source: "task",
			measures: [
				{ id: "m1", measure: "task.count" },
				{ id: "m2", measure: "task.count" },
				{ id: "m3", measure: "task.spend" },
				{ id: "m4", measure: "task.wait" },
			],
			calc: [
				{ id: "c1", formula: ratio("m1", "m2") },
				{ id: "c2", formula: { op: "*", args: [ratio("m1", "m2"), { lit: 100 }] } },
				{ id: "c3", formula: ratio("m3", "m1") },
				{ id: "c4", formula: { op: "-", args: [{ ref: "m4" }, { ref: "m4", of: "previous" }] } },
			],
		});
		const read = (id: string) => {
			const c = columns.find((col) => col.id === id);
			return [c?.format, c?.fraction, c?.signed];
		};
		expect(["c1", "c2", "c3", "c4"].map((id) => read(id))).toEqual([
			["percent", true, undefined],
			["percent", undefined, undefined],
			[undefined, undefined, undefined],
			["duration", undefined, true],
		]);
	});

	it("type a sum of whole numbers as whole, and their average as a decimal", () => {
		const columns = resultColumns(model, {
			kind: "aggregate",
			source: "task",
			measures: [
				{ id: "m1", measure: "task.seats" },
				{ id: "m2", measure: "task.avgSeats" },
				{ id: "m3", measure: "task.hours" },
			],
		});
		expect(columns.map((c) => c.type)).toEqual(["int", "decimal", "decimal"]);
	});

	it("name a member with no label in words: camel case and underscores alike", () => {
		expect(
			["task.createdAt", "form_answers", "moderation__patterns"].map((id) => memberLabel(id)),
		).toEqual(["Created at", "Form answers", "Moderation patterns"]);
	});
});
