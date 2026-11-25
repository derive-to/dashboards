import type { ResultCell, ResultColumn, TileAnswer } from "@derive-to/dashboards-core";
import { ENGLISH } from "@derive-to/dashboards-react";
import { describe, expect, it } from "vitest";
import { collectionWork } from "../../react/test/work";
import { answerFlow, answerRows, answerStack, answerSwarm } from "../src/index";
import { answer } from "./answer-parts";

// Benchmark guards: a reader of a tile's answer grows no faster than the answer. Ten times the
// rows, each a new category, may take at most about ten times the work (twenty, for slack). The
// work is counted, not timed: every read of a cell of the answer, and every lookup, write and add
// of a map or a set (where a reader and the dashboard's book of palette places keep what they
// work out). A treemap of ten thousand accounts asks the book for ten thousand places.

const GROWTH = 20;
const format = { locale: "en-US", messages: ENGLISH };

const dimension = (id: string): ResultColumn => ({
	id,
	role: "dimension",
	label: id,
	type: "string",
	member: `account.${id}`,
});
const MRR: ResultColumn = {
	id: "m1",
	role: "measure",
	label: "MRR",
	type: "decimal",
	unit: "USD",
	additive: true,
};
const SCORE: ResultColumn = { id: "m2", role: "measure", label: "Score", type: "int" };

/** Reads so far of the answer's cells. */
const reads = { cells: 0 };

/** A list whose every element read is counted. */
const counted = <A extends readonly unknown[]>(values: A): A =>
	new Proxy(values, {
		get(target, key, receiver) {
			if (typeof key === "string" && /^\d+$/u.test(key)) reads.cells += 1;
			return Reflect.get(target, key, receiver) as unknown;
		},
	});

/** An answer of these columns with a row for each of `count`, every read of a row and a cell counted. */
const answerOf = (
	columns: ResultColumn[],
	count: number,
	row: (i: number) => ResultCell[],
): TileAnswer =>
	answer(columns, counted(Array.from({ length: count }, (_v, i) => counted(row(i)))));

/** How much work a task does: its reads of the answer, and its map and set operations. */
function work(task: () => unknown): number {
	reads.cells = 0;
	return collectionWork(task) + reads.cells;
}

const money = (i: number): ResultCell => ({ t: "decimal", v: `${String(i % 997)}.25` });

/** Each reader, of an answer of `n` rows, each a new category (or a new part, end or point). */
const CASES: [name: string, read: (n: number) => () => unknown][] = [
	[
		"rows of a category each",
		(n) => {
			const given = answerOf([dimension("account"), MRR], n, (i) => [`a${String(i)}`, money(i)]);
			return () => answerRows({ answer: given, ...format });
		},
	],
	[
		"a stack, a new part each row",
		(n) => {
			const given = answerOf([dimension("plan"), dimension("reason"), MRR], n, (i) => [
				`p${String(i % 10)}`,
				`r${String(i)}`,
				money(i),
			]);
			return () => answerStack({ answer: given, ...format });
		},
	],
	[
		"a flow, a new end each row",
		(n) => {
			const given = answerOf([dimension("from"), dimension("to"), MRR], n, (i) => [
				`s${String(i % 10)}`,
				`e${String(i)}`,
				money(i),
			]);
			return () => answerFlow({ answer: given, ...format });
		},
	],
	[
		"a swarm, a new point each row, in groups",
		(n) => {
			const given = answerOf([dimension("account"), dimension("plan"), SCORE, MRR], n, (i) => [
				`a${String(i)}`,
				`p${String(i % 4)}`,
				i % 100,
				money(i),
			]);
			return () => answerSwarm({ answer: given, ...format });
		},
	],
];

describe("benchmark guards: a reader of ten times the rows takes at most about ten times the work", () => {
	it.each(CASES)("%s", (_name, read) => {
		const small = work(read(200));
		const large = work(read(2000));
		expect(small).toBeGreaterThan(0);
		expect(large).toBeLessThanOrEqual(GROWTH * small);
	});
});
