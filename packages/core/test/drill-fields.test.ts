import { describe, expect, it } from "vitest";
import { defineModel } from "../src/index";
import { drillMembers } from "../src/query/drill/fields";
import { lineSemantics } from "../src/query/drill/internal";

describe("which fields a drill offers with no setup", () => {
	it("with no hint and no small field, offers no field, free text and ids included", () => {
		const plain = defineModel({
			version: 1,
			sources: {
				ticket: {
					in: "main",
					key: ["id"],
					joins: {
						owner: { to: "ticket", on: [["owner_id", "id"]], relationship: "many_to_one" },
					},
					measures: { count: { kind: "count", merge: "sum" } },
					dimensions: {
						id: { kind: "string", column: "id", collation: "binary" },
						ownerId: { kind: "string", column: "owner_id", collation: "binary" },
						queue: { kind: "string", column: "queue", collation: "binary" },
						channel: { kind: "string", column: "channel", collation: "binary" },
					},
				},
			},
		});
		expect(drillMembers(plain, "ticket", () => true)).toEqual([]);
	});

	it("offers the fields drill.prefer names, in its order", () => {
		const preferred = defineModel({
			version: 1,
			sources: {
				ticket: {
					in: "main",
					key: ["id"],
					drill: { prefer: ["channel", "queue"] },
					measures: { count: { kind: "count", merge: "sum" } },
					dimensions: {
						subject: { kind: "string", column: "subject", collation: "binary" },
						queue: { kind: "string", column: "queue", collation: "binary" },
						channel: { kind: "string", column: "channel", collation: "binary" },
					},
				},
			},
		});
		expect(drillMembers(preferred, "ticket", () => true)).toEqual([
			"ticket.channel",
			"ticket.queue",
		]);
	});
});

describe("a ratio's rows", () => {
	const ratioModel = (numerator: object, denominator: object) =>
		defineModel({
			version: 1,
			sources: {
				deal: {
					in: "main",
					key: ["id"],
					measures: {
						top: numerator as never,
						bottom: denominator as never,
						rate: { kind: "ratio", numerator: "top", denominator: "bottom", merge: "none" },
					},
					dimensions: {
						stage: { kind: "string", column: "stage", collation: "binary" },
						amount: { kind: "number", column: "amount" },
						buyer: { kind: "string", column: "buyer", collation: "binary" },
					},
				},
			},
		});
	const items = (numerator: object, denominator: object) =>
		lineSemantics(
			ratioModel(numerator, denominator),
			{ kind: "aggregate", source: "deal", measures: [{ id: "m1", measure: "deal.rate" }] },
			{ steps: [], measure: "m1" },
		).items;
	const won = { member: "deal.stage", op: "equals", values: ["won"] };

	it("list only for a rate of rows, every numerator row a denominator row", () => {
		const all = { kind: "count", merge: "sum" };
		expect(items({ ...all, where: won }, all).ok).toBe(true);
		expect(items({ kind: "sum", of: "amount", numeric: "float", merge: "sum" }, all)).toMatchObject(
			{
				ok: false,
				code: "RATIO_NOT_ROWS",
			},
		);
		expect(items({ kind: "count", distinct: "buyer", merge: "none" }, all).ok).toBe(false);
		// The denominator counts closed deals; a numerator not limited to them is not a share of them.
		const closed = { member: "deal.stage", op: "in", values: ["won", "lost"] };
		for (const where of [closed, { all: [closed] }, { all: [closed, won] }]) {
			expect(items({ ...all, where: { all: [won, closed] } }, { ...all, where }).ok).toBe(true);
		}
		expect(items({ ...all, where: won }, { ...all, where: closed }).ok).toBe(false);
		expect(items({ ...all, where: { all: [won, closed] } }, { ...all, where: closed }).ok).toBe(
			true,
		);
	});
});
