import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type GroupNode, pairKey, type Scene, type SceneNode } from "../src/index";
import {
	drawMore,
	type More,
	type Plain,
	panelled,
	pearson,
	plainOf,
	settledMore,
} from "./scatter-more-cases";
import { flat } from "./scene";
import { type Drawn, sceneLaws } from "./scene-laws";

/**
 * A scatter in panels keeps every law of a chart, and these of its own, for any points in
 * groups, any fit, levels and corners (`scatter-more-cases.ts`): every panel places its dots on
 * the same two scales, read from where its plot starts; a point's dot is in its own group's
 * panel, the points in no group in their own; a panel's count and its line's r match its
 * points; and the height it asks for does not hang on the height it is given, draws every
 * panel and leaves none out, and is the height it answers when asked only for that.
 */

/** The key of the panel of the points in no group, as the scene names it. */
const NONE = pairKey("", "none");

/** How far two places that should be one may stand apart, in pixels. */
const HAIR = 0.01;

/** The panels of a scene: its groups of one series each. */
const panelsIn = (scene: Scene): GroupNode[] =>
	scene.nodes.flatMap((node) => (node.kind === "group" && node.part === "series" ? [node] : []));

/** Where a panel's plot starts across and ends down, read off its hairlines. */
function plotOf(panel: GroupNode): { left: number; bottom: number } | undefined {
	const lines = flat(panel.children).flatMap((node) =>
		node.kind === "line" && node.part === "grid" ? [node] : [],
	);
	const level = lines.filter((line) => line.y1 === line.y2);
	const upright = lines.filter((line) => line.x1 === line.x2);
	if (level.length === 0 || upright.length === 0) return undefined;
	return {
		left: Math.min(...level.map((line) => line.x1)),
		bottom: Math.max(...upright.map((line) => line.y2)),
	};
}

/** The dots of a panel, by their points' keys. */
const dotsIn = (panel: GroupNode) =>
	flat(panel.children).flatMap((node: SceneNode) =>
		node.kind === "circle" && node.part === "dot" && node.key !== undefined ? [node] : [],
	);

/**
 * Whether pairs of a value and a place all lie on one straight line. Each value is read as its
 * share of the way from the least to the greatest, never through a slope: over a span as small
 * as a subnormal number, a slope overflows where a share stays between 0 and 1.
 */
function onOneLine(pairs: readonly { value: number; place: number }[]): boolean {
	const sorted = pairs.toSorted((a, b) => a.value - b.value);
	const first = sorted[0];
	const last = sorted.at(-1);
	if (first === undefined || last === undefined) return true;
	const span = last.value - first.value;
	const share = (value: number) => (span === 0 ? 0 : (value - first.value) / span);
	return sorted.every(
		(pair) =>
			Math.abs(first.place + share(pair.value) * (last.place - first.place) - pair.place) <= HAIR,
	);
}

/** The points of a panel's group, by its key. */
const groupOf = (key: unknown) => (key === NONE ? undefined : String(key));

/** The points of one panel. */
const ownOf = (plain: readonly Plain[], key: unknown) =>
	plain.filter((p) => p.group === groupOf(key));

/** A scatter in panels drawn at a height. */
const at = (more: More, height: number, sizing?: true) =>
	drawMore(more, { ...more.env, height, ...(sizing === undefined ? {} : { sizing }) });

/** How many panels a scatter's points owe: one a group, and one for those in none. */
const owedPanels = (plain: readonly Plain[]) => new Set(plain.map((p) => p.group ?? NONE)).size;

describe("a scatter in panels", () => {
	sceneLaws(
		panelled.map(
			(more): Drawn => ({
				env: more.env,
				draw: () => drawMore(more),
				settled: () => drawMore(settledMore(more)),
				some: plainOf(more.points).length > 0,
				valuesUnder: true,
			}),
		),
	);

	it("places every panel's dots on the same two scales", () => {
		fc.assert(
			fc.property(panelled, (more) => {
				const scene = drawMore(more);
				const byKey = new Map(plainOf(more.points).map((p) => [p.key, p]));
				const across: { value: number; place: number }[] = [];
				const down: { value: number; place: number }[] = [];
				for (const panel of panelsIn(scene)) {
					const plot = plotOf(panel);
					if (plot === undefined) continue;
					for (const dot of dotsIn(panel)) {
						const p = byKey.get(dot.key ?? "");
						if (p === undefined) continue;
						across.push({ value: p.x, place: dot.cx - plot.left });
						down.push({ value: p.y, place: dot.cy - plot.bottom });
					}
				}
				expect(onOneLine(across)).toBe(true);
				expect(onOneLine(down)).toBe(true);
			}),
		);
	});

	it("draws a point's dot in its own group's panel", () => {
		fc.assert(
			fc.property(panelled, (more) => {
				const scene = drawMore(more);
				const byKey = new Map(plainOf(more.points).map((p) => [p.key, p]));
				for (const panel of panelsIn(scene))
					for (const dot of dotsIn(panel))
						expect(byKey.get(dot.key ?? "")?.group).toBe(groupOf(panel.key));
			}),
		);
	});

	it("writes beside a panel's name its count and its line's r, as its points say", () => {
		fc.assert(
			fc.property(panelled, (more) => {
				const scene = drawMore(more);
				const plain = plainOf(more.points);
				for (const panel of panelsIn(scene)) {
					const own = ownOf(plain, panel.key);
					const aside = flat(panel.children).find((n) => n.kind === "text" && n.part === "size");
					if (aside?.kind !== "text") continue;
					const read = /^([\d,]+) points?(?:, r = (\S+))?$/u.exec(aside.text);
					expect(read).not.toBeNull();
					expect(Number((read?.[1] ?? "").replaceAll(",", ""))).toBe(own.length);
					if (read?.[2] === undefined) continue;
					expect(more.options.fit).toBe("line");
					const r = pearson(own) ?? Number.NaN;
					expect(Math.abs(Number(read[2].replace("−", "-")) - r)).toBeLessThanOrEqual(0.0051);
				}
			}),
		);
	});

	it("asks for a height that hangs not on the one given, draws every panel there, and answers it when asked only that", () => {
		fc.assert(
			fc.property(panelled, fc.integer({ min: 80, max: 900 }), (more, other) => {
				const natural = at(more, more.env.height).natural;
				const plain = plainOf(more.points);
				if (natural === undefined || plain.length === 0) return;
				expect(at(more, other).natural).toBe(natural);
				expect(at(more, natural, true).natural).toBe(natural);
				const full = at(more, natural);
				expect(full.left ?? []).toEqual([]);
				expect(panelsIn(full)).toHaveLength(owedPanels(plain));
			}),
		);
	});
});
