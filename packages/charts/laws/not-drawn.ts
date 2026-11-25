import * as fc from "fast-check";
import {
	type Env,
	type FlowData,
	flowChart,
	measure,
	partsChart,
	type Scene,
	type StackArrange,
	stackChart,
	swarmChart,
	tableMeasure,
	treemapChart,
	type Value,
} from "../src/index";
import { of } from "./scene";

// What the five kinds of a whole, a stack, a flow and a swarm name on the lines under a plot of
// what they did not draw, and why each was not: a law reads each name back to the data it was
// given, and holds the words of the group it sits in to that reason. Every name is a plain label
// of its own ("P3", "R2 · P1", "s to t4"), so it reads back to one thing.

/** Why a thing is not drawn, as the data says it. */
type Reason = "none" | "below" | "zero" | "small" | "paths" | "past" | "room";

/** The words a group of each reason may open with: the same in every kind. */
const HEADS: Record<Reason, readonly string[]> = {
	none: ["No value", "No value, not in the shares"],
	below: ["Below zero"],
	zero: ["Zero"],
	small: ["Too small to draw"],
	paths: ["No paths"],
	past: ["Not shown"],
	room: ["Not shown"],
};

/** A value's reason not to be drawn in a whole: missing, below zero or zero; none for one above zero. */
const valueReason = (value: Value): Reason | undefined => {
	if (value === null) return "none";
	if (value < 0) return "below";
	return value === 0 ? "zero" : undefined;
};

/** A drawn kind, and the reason the data gives for each name it may write as not drawn. */
export type Case = { kind: string; scene: Scene; reasons: ReadonlyMap<string, Reason> };

/** A name set apart by isolates, as every line that names things sets each. */
const ISOLATED = /⁨(?<name>[^⁨⁩]*)⁩/gu;

/**
 * Every name on a line of a scene that sits in a group whose words are not its own reason's,
 * or that reads back to no reason at all: "Not drawn: P2" for a part with no value, "Below
 * zero: P4" for one of zero.
 */
export function misgrouped(drawn: Case): string[] {
	const lines = of(drawn.scene, "more", "text").map((node) => node.full ?? node.text);
	return lines.flatMap((line) =>
		line.split(/\. (?=[^⁨⁩]*⁨|[A-Z])/u).flatMap((sentence) => {
			const head = sentence.slice(0, Math.max(0, sentence.indexOf(": ")));
			return [...sentence.matchAll(ISOLATED)].flatMap((found) => {
				const name = found.groups?.name ?? "";
				const reason = drawn.reasons.get(name);
				const fits = reason !== undefined && HEADS[reason].includes(head);
				return fits ? [] : [`${drawn.kind}: "${name}" (${String(reason)}) under "${head}"`];
			});
		}),
	);
}

/** Values of a whole as a host sends them: above zero, zero, below zero, missing, and tiny. */
const wholeValues = fc.array(
	fc.oneof(
		{ weight: 4, arbitrary: fc.integer({ min: 1, max: 90_000 }) },
		{ weight: 1, arbitrary: fc.constant(0) },
		{ weight: 1, arbitrary: fc.integer({ min: -5000, max: -1 }) },
		{ weight: 1, arbitrary: fc.constant(null) },
		{ weight: 1, arbitrary: fc.constant(0.001) },
	),
	{ minLength: 1, maxLength: 40 },
);

/** Any size a chart is drawn at, small ones often, so lines are cut short and rows left out. */
const sizes: fc.Arbitrary<Env> = fc
	.record({
		width: fc.integer({ min: 160, max: 1400 }),
		height: fc.integer({ min: 100, max: 700 }),
	})
	.map((size) => ({ ...size, measure: tableMeasure, locale: "en-US" }));

const visits = measure("Visits");

/** A parts chart and a treemap of the same values, "P0" on. */
const wholes = fc.record({ values: wholeValues, env: sizes }).chain(({ values, env }) => {
	const rows = values.map((value, i) => ({ label: `P${String(i)}`, value }));
	const reasons = new Map(rows.map((row) => [row.label, valueReason(row.value) ?? "small"]));
	return fc.constantFrom<Case[]>([
		{
			kind: "parts",
			scene: partsChart(rows, { measure: visits }, env),
			// A part above zero is a segment, or in Other: never named on a line.
			reasons: new Map([...reasons].filter(([, why]) => why !== "small")),
		},
		{ kind: "treemap", scene: treemapChart(rows, { measure: visits }, env), reasons },
	]);
});

/** A rate, which a stack draws side by side and cannot fold past the palette into Other. */
const rate = measure("Churn", { percent: true });

/**
 * A stack of rows "R0" on by parts "P0" on, in any arrangement, of a count or of a rate (with
 * more parts than the palette has colours, some left out).
 */
const stacks = fc
	.record({
		rows: fc.integer({ min: 1, max: 30 }),
		parts: fc.integer({ min: 1, max: 9 }),
		values: fc.array(wholeValues, { minLength: 30, maxLength: 30 }),
		arrange: fc.constantFrom<StackArrange>("stacked", "share", "grouped"),
		adds: fc.boolean(),
		env: sizes,
	})
	.map(({ rows, parts, values, arrange, adds, env }): Case[] => {
		const grid = Array.from({ length: rows }, (_r, r) =>
			Array.from({ length: parts }, (_p, p) => values[r]?.[p] ?? 1),
		);
		const data = {
			rows: grid.map((_v, r) => ({ label: `R${String(r)}` })),
			parts: Array.from({ length: parts }, (_p, p) => ({ label: `P${String(p)}` })),
			values: grid,
		};
		const pairs = grid.flatMap((row, r) =>
			row.flatMap((value, p) => {
				const why = valueReason(value);
				return why === undefined ? [] : [[`R${String(r)} · P${String(p)}`, why] as const];
			}),
		);
		const left = data.rows.map((row) => [row.label, "room"] as const);
		// A part is named alone only when it is left out past the palette.
		const past = data.parts.map((part) => [part.label, "past"] as const);
		const scene = stackChart(data, { measure: adds ? visits : rate, arrange }, env);
		const kind = `stack ${adds ? arrange : "of a rate"}`;
		return [{ kind, scene, reasons: new Map([...pairs, ...left, ...past]) }];
	});

/** A flow from "s" to an end "t0" on for each value, and a node listed that no link has. */
const flows = fc.record({ values: wholeValues, env: sizes }).map(({ values, env }): Case[] => {
	const data: FlowData<Value> = {
		links: values.map((value, i) => ({ from: "s", to: `t${String(i)}`, value })),
		nodes: [{ key: "x", label: "x" }],
	};
	const links = values.flatMap((value, i) => {
		const why = valueReason(value);
		return why === undefined ? [] : [[`s to t${String(i)}`, why] as const];
	});
	const scene = flowChart(data, { measure: visits }, env);
	return [{ kind: "flow", scene, reasons: new Map([...links, ["x", "paths"]]) }];
});

/** A swarm of points in groups "G0" on, more than some sizes have rows for. */
const swarms = fc
	.record({ values: wholeValues, groups: fc.integer({ min: 1, max: 30 }), env: sizes })
	.map(({ values, groups, env }): Case[] => {
		const points = values.map((value, i) => ({
			label: `p${String(i)}`,
			value,
			group: `G${String(i % groups)}`,
		}));
		const reasons = new Map(points.map((point) => [point.group, "room" as const]));
		return [{ kind: "swarm", scene: swarmChart(points, { measure: visits }, env), reasons }];
	});

/** Every kind that names what it did not draw, drawn from data with something of each reason. */
export const cases: fc.Arbitrary<Case[]> = fc.oneof(wholes, stacks, flows, swarms);
