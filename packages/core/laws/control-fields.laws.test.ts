import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DERIVE_ROWS } from "../conformance/derive-rows";
import {
	type ComposedTile,
	type Control,
	composeTile,
	controlFieldIssues,
	type Doc,
	type Model,
	type SourceDef,
} from "../src/index";
import { evaluate } from "../src/oracle/index";
import { deriveModel } from "../test/fixtures/derive-model";
import { calendar, principal } from "./engine-queries";

/**
 * A filter control names a field (`member`) and the same field on other sources (`also`), and
 * the order is the precedence: a tile is narrowed through the first named field its own source
 * reads, and through none when no field fits, which reports the pick dropped. Checked over
 * generated small models (a few sources, each with or without each field) and every order of
 * the fields a control names. On the fixture's rows, a pick through any of them only narrows.
 */

const SOURCES = ["s0", "s1", "s2"] as const;
const FIELDS = ["plan", "tier"] as const;
const PICK = { op: "in" as const, values: ["pro"] };

/** A source with the fields it is given, all of them text. */
const sourceWith = (fields: readonly string[]): SourceDef => ({
	in: "main",
	key: ["id"],
	measures: { count: { kind: "count", merge: "sum" } },
	dimensions: Object.fromEntries(
		fields.map((f) => [f, { kind: "string", column: f, collation: "binary" }]),
	),
});

/** A model of the three sources, each with any of the two fields. */
const smallModel = fc.tuple(...SOURCES.map(() => fc.subarray([...FIELDS]))).map(
	(fields): Model => ({
		version: 1,
		sources: Object.fromEntries(SOURCES.map((s, i) => [s, sourceWith(fields[i] ?? [])])),
	}),
);

/** Every field id the sources could have, in a generated order, at least one of them. */
const named = fc.shuffledSubarray(
	SOURCES.flatMap((s) => FIELDS.map((f) => `${s}.${f}`)),
	{ minLength: 1 },
);

const filterControl = (ids: readonly string[]): Control => {
	const [member = "", ...also] = ids;
	return {
		id: "plan",
		label: "Plan",
		kind: "filter",
		member,
		...(also.length === 0 ? {} : { also }),
		ops: ["in", "notIn"],
		multi: true,
	};
};

/** A dashboard of one count tile on `source`, with one filter control. */
const docOf = (source: string, control: Control): Doc => ({
	specVersion: 1,
	meta: { title: "Plans" },
	tabs: [{ id: "main", title: "Main", layout: [] }],
	widgets: {
		n: {
			kind: "number",
			title: "N",
			queries: {
				main: { kind: "aggregate", source, measures: [{ id: "n", measure: `${source}.count` }] },
			},
		},
	},
	controls: [control],
	scope: { bySource: {} },
});

/** Whether a source reads a field, said apart from the resolver: it is the source's own. */
const reads = (model: Model, source: string, id: string) => {
	const [owner, name = ""] = id.split(".");
	const def = model.sources[source];
	return owner === source && def !== undefined && Object.hasOwn(def.dimensions, name);
};

const tileOn = (model: Model, source: string, ids: readonly string[]): ComposedTile =>
	composeTile({
		model,
		doc: docOf(source, filterControl(ids)),
		widgetId: "n",
		picks: { plan: PICK },
	});

describe("a filter control naming several fields", () => {
	it("narrows a tile through the first named field its source reads, or reports the pick dropped", () => {
		fc.assert(
			fc.property(smallModel, named, fc.constantFrom(...SOURCES), (model, ids, source) => {
				const tile = tileOn(model, source, ids);
				const first = ids.find((id) => reads(model, source, id));
				const expected =
					first === undefined
						? { filters: undefined, coverage: { applied: [], dropped: ["plan"] } }
						: { filters: { member: first, ...PICK }, coverage: { applied: ["plan"], dropped: [] } };
				expect({ filters: tile.query.filters, coverage: tile.coverage }).toEqual(expected);
			}),
			{ numRuns: 400 },
		);
	});

	it("reports a pick applied at most once per control, and either applied or dropped", () => {
		fc.assert(
			fc.property(smallModel, named, fc.constantFrom(...SOURCES), (model, ids, source) => {
				const { applied, dropped } = tileOn(model, source, ids).coverage;
				expect([...applied, ...dropped]).toEqual(["plan"]);
			}),
			{ numRuns: 200 },
		);
	});

	it("passes the model check only when no tile's source reads two of its fields", () => {
		fc.assert(
			fc.property(smallModel, named, (model, ids) => {
				if (controlFieldIssues([filterControl(ids)], model).length > 0) return;
				for (const source of SOURCES)
					expect(ids.filter((id) => reads(model, source, id)).length).toBeLessThanOrEqual(1);
			}),
			{ numRuns: 400 },
		);
	});
});

// The fixture's text fields, each of a source a tile is on or reached through a join, for the
// law that a pick through any of them only narrows the rows the oracle reads.
const FIXTURE_FIELDS = [
	"job.status",
	"job.kind",
	"artifact.kind",
	"comment.state",
	"comment.artifact.kind",
	"version.source",
	"view.viewerKind",
	"agent.name",
	"job.agent.name",
] as const;
const TILE_SOURCES = ["job", "artifact", "comment", "version", "view", "agent"] as const;
const VALUES = ["done", "failed", "doc", "open", "upload", "user", "Writer", "zz"];

type Input = Parameters<typeof evaluate>[0];

function count(tile: ComposedTile, p: Input["principal"], c: Input["calendar"]): number {
	const [row] = evaluate({
		model: deriveModel,
		data: DERIVE_ROWS,
		query: tile.query,
		principal: p,
		locks: [],
		now: new Date(Date.UTC(2026, 10, 11)),
		calendar: c,
	}).rows;
	const cell: unknown = row?.[0];
	return Number(typeof cell === "object" && cell !== null && "v" in cell ? cell.v : (cell ?? 0));
}

describe("a pick through any of a control's fields", () => {
	it("only narrows: a tile counts no more rows with the pick than without it", () => {
		const fields = fc.shuffledSubarray([...FIXTURE_FIELDS], { minLength: 1 });
		const pick = fc.record({
			op: fc.constantFrom("in" as const, "notIn" as const),
			values: fc.subarray(VALUES, { minLength: 1 }),
		});
		fc.assert(
			fc.property(
				fields,
				fc.constantFrom(...TILE_SOURCES),
				pick,
				principal,
				calendar,
				(ids, source, picked, p, c) => {
					const doc = docOf(source, filterControl(ids));
					const tile = (picks: Record<string, typeof picked>) =>
						composeTile({ model: deriveModel, doc, widgetId: "n", picks });
					expect(count(tile({ plan: picked }), p, c)).toBeLessThanOrEqual(count(tile({}), p, c));
				},
			),
			{ numRuns: 300 },
		);
	});
});
