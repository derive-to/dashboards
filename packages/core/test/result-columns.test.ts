import { describe, expect, it } from "vitest";
import { defineModel, resultColumns, shareOf } from "../src/index";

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
			dimensions: { name: { kind: "string", column: "name", collation: "binary" } },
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
				p90: { kind: "percentile", of: "hours", p: 90, merge: "none" },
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
				done: { kind: "boolean", column: "done" },
			},
		},
	},
});

describe("result columns", () => {
	it("label and type each column from the model, in row order", () => {
		const columns = resultColumns(model, {
			kind: "aggregate",
			source: "task",
			measures: [
				{ as: "m1", measure: "task.count" },
				{ as: "m2", measure: "task.spend" },
				{ as: "m3", measure: "task.hours", label: "Logged" },
			],
			dimensions: [
				{ as: "d1", member: "task.assignee.name" },
				{ as: "d2", member: "task.done" },
			],
			time: {
				dimension: "task.createdAt",
				grain: "month",
				range: { last: 3, unit: "month", includeCurrent: true },
			},
		});
		expect(columns).toEqual([
			{ as: "t", label: "Month", type: "time", grain: "month" },
			{ as: "d1", label: "Assignee", type: "string" },
			{ as: "d2", label: "Done", type: "boolean" },
			{ as: "m1", label: "Count", type: "int" },
			{ as: "m2", label: "Spend", type: "decimal", unit: "USD" },
			{ as: "m3", label: "Logged", type: "decimal" },
		]);
	});

	it("make a calc exact only when every operand is exact", () => {
		const columns = resultColumns(model, {
			kind: "aggregate",
			source: "task",
			measures: [
				{ as: "m1", measure: "task.hours" },
				{ as: "m2", measure: "task.count" },
				{ as: "m3", measure: "task.p90" },
			],
			calc: [
				{ as: "c1", formula: { op: "/", args: [{ ref: "m1" }, { ref: "m2" }] } },
				{ as: "c2", formula: { op: "-", args: [{ ref: "m3" }, { lit: 1 }] } },
				{ as: "c3", formula: { op: "*", args: [{ ref: "c1" }, { ref: "c2" }] } },
			],
		});
		expect(columns.slice(3).map((c) => c.type)).toEqual(["decimal", "float", "float"]);
	});

	it("label a calc, and carry its format and the one unit its measures share", () => {
		const columns = resultColumns(model, {
			kind: "aggregate",
			source: "task",
			measures: [
				{ as: "m1", measure: "task.spend" },
				{ as: "m2", measure: "task.count" },
			],
			calc: [
				{ as: "c1", formula: shareOf("m1"), format: "percent", label: "Share of spend" },
				{
					as: "c2",
					formula: { op: "/", args: [{ ref: "m1" }, { ref: "m2" }] },
					format: "currency",
				},
				{ as: "c3", formula: { ref: "m2" } },
			],
		});
		expect(columns.slice(2)).toEqual([
			{ as: "c1", label: "Share of spend", type: "decimal", format: "percent" },
			{ as: "c2", label: "Calc 2", type: "decimal", format: "currency", unit: "USD" },
			{ as: "c3", label: "Calc 3", type: "decimal" },
		]);
	});
});
