import { describe, expect, it } from "vitest";
import type { Op, WireFilter } from "../src/index";
import { evaluateFilter, type RowReader, UnboundFilterError } from "../src/oracle/index";

type Row = { [key: string]: string | number | null | Row[] };

const reader: RowReader<Row> = {
	value: (row, member) => {
		const v = row[member.split(".").at(-1) as string];
		return Array.isArray(v) ? undefined : v;
	},
	collation: (member) => (member === "ticket.title" ? "ci" : "binary"),
	children: (row, join) => (row[join] as Row[] | undefined) ?? [],
};

const ticket: Row = {
	status: "open",
	title: "Refund Request",
	team: null,
	comments: [
		{ state: "resolved", author: "ana" },
		{ state: "open", author: "raj" },
	],
};
const bare: Row = { status: "closed", title: "x", team: "core", comments: [] };

const leaf = (member: string, op: Op, ...values: (string | number | null)[]): WireFilter => ({
	member,
	op,
	values,
});

describe("evaluateFilter", () => {
	it("gives all of nothing true and any of nothing false", () => {
		expect(evaluateFilter({ all: [] }, ticket, reader)).toBe(true);
		expect(evaluateFilter({ any: [] }, ticket, reader)).toBe(false);
	});

	it("combines leaves with all, any and not", () => {
		const open = leaf("ticket.status", "equals", "open");
		const core = leaf("ticket.team", "equals", "core");
		expect(evaluateFilter({ all: [open, core] }, ticket, reader)).toBe(false);
		expect(evaluateFilter({ any: [open, core] }, ticket, reader)).toBe(true);
		expect(evaluateFilter({ not: open }, ticket, reader)).toBe(false);
	});

	it("keeps null out of a positive match even under not", () => {
		// team is null: "equals core" is false, so NOT of it is true, and "notEquals core" is true.
		const core = leaf("ticket.team", "equals", "core");
		expect(evaluateFilter(core, ticket, reader)).toBe(false);
		expect(evaluateFilter({ not: core }, ticket, reader)).toBe(true);
		expect(evaluateFilter(leaf("ticket.team", "notEquals", "core"), ticket, reader)).toBe(true);
	});

	it("uses the member's collation", () => {
		expect(evaluateFilter(leaf("ticket.title", "contains", "refund"), ticket, reader)).toBe(true);
		expect(evaluateFilter(leaf("ticket.status", "equals", "OPEN"), ticket, reader)).toBe(false);
	});

	it("matches some when one child row matches the whole inner filter", () => {
		const openByRaj: WireFilter = {
			some: {
				join: "comments",
				where: {
					all: [leaf("comment.state", "equals", "open"), leaf("comment.author", "equals", "raj")],
				},
			},
		};
		const openByAna: WireFilter = {
			some: {
				join: "comments",
				where: {
					all: [leaf("comment.state", "equals", "open"), leaf("comment.author", "equals", "ana")],
				},
			},
		};
		expect(evaluateFilter(openByRaj, ticket, reader)).toBe(true);
		// "open" and "ana" are on different child rows, so no single row matches.
		expect(evaluateFilter(openByAna, ticket, reader)).toBe(false);
	});

	it("matches none when no child row matches, including when there are no children", () => {
		const noOpen: WireFilter = {
			none: { join: "comments", where: leaf("comment.state", "equals", "open") },
		};
		expect(evaluateFilter(noOpen, ticket, reader)).toBe(false);
		expect(evaluateFilter(noOpen, bare, reader)).toBe(true);
		expect(
			evaluateFilter(
				{ some: { join: "comments", where: leaf("comment.state", "set") } },
				bare,
				reader,
			),
		).toBe(false);
	});

	it("refuses a filter that is not bound", () => {
		expect(() =>
			evaluateFilter({ member: "ticket.owner", op: "equals", viewer: "id" }, ticket, reader),
		).toThrow(UnboundFilterError);
	});
});
