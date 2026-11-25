import { percentText } from "../src/data/format";
import { keyOf, type PartRow, type Scene, type SceneNode } from "../src/index";
import { of, pastWords, stopsOf } from "./scene";
import { type Datum, offScale, PARTING, type Placed } from "./scene-data";
import type { Painted } from "./scene-reads";

// Readers of a parts chart, for its laws: its segments as drawn, and what the data owes them. What is owed is worked out from the parts given, never from
// the chart's own numbers; the only thing read off the picture is which parts it folded into
// Other, which a law of its own holds to the rule.

/** A segment as drawn. */
type Rect = Extract<SceneNode, { kind: "rect" }>;

/** What a law of order and shares reads of a chart's input: its parts, and the order asked for. */
type Ordered = { parts: readonly PartRow[]; sort?: "given" | "value" | undefined };

/** The bar's segments, left to right. */
export const segmentsOf = (scene: Scene): Rect[] =>
	of(scene, "bar", "rect").toSorted((a, b) => a.x - b.x);

/** A part given that has a length: a finite value above zero. */
const valued = (part: PartRow): part is PartRow & { value: number } =>
	typeof part.value === "number" && Number.isFinite(part.value) && part.value > 0;

/** Whether a part is Other, as a host says it: by its flag or its name. */
export const otherGiven = (part: PartRow) =>
	part.other === true || part.label.trim().toLowerCase() === "other";

/** The keys a scene names as left out: folded into Other, or not drawn. */
export const leftKeys = (scene: Scene) => new Set((scene.left ?? []).map((left) => left.key));

/**
 * The parts given that stand for a segment of their own: with a length, not Other, not left
 * out. None in a chart that is its header alone, which owes no segment (a law of every chart
 * holds it to drawing when it has the room).
 */
export const namedOf = (scene: Scene, parts: readonly PartRow[]) => {
	const left = leftKeys(scene);
	const drawn = pastWords(scene).length > 0;
	return parts.filter((p) => drawn && valued(p) && !otherGiven(p) && !left.has(keyOf(p)));
};

/**
 * What each segment owes, by key: its share of the parts with a length, a named part's its
 * value's and Other's the rest's, added up from the parts themselves. The key of a segment
 * that is no named part's is Other's.
 */
function owed(scene: Scene, parts: readonly PartRow[]): Datum[] {
	const named = new Set(namedOf(scene, parts));
	const keys = new Set([...named].map((p) => keyOf(p)));
	const total = parts.filter((p) => valued(p)).reduce((sum, p) => sum + p.value, 0);
	const rest = parts
		.filter((p) => valued(p) && !named.has(p))
		.reduce((sum, p) => sum + Number(p.value), 0);
	const other = segmentsOf(scene).filter((s) => !keys.has(s.key ?? ""));
	return [
		...[...named].map((p) => ({ key: keyOf(p), value: Number(p.value) / total })),
		...other.map((s) => ({ key: s.key ?? "", value: rest / total })),
	];
}

/** Every segment whose length is not its share of the bar: on one scale from zero with the rest. */
export function segmentsOffData(scene: Scene, parts: readonly PartRow[]): string[] {
	const marks: Placed[] = segmentsOf(scene).map((s) => ({ key: s.key, at: s.width }));
	return offScale(marks, owed(scene, parts), { zero: 0 });
}

/** How far the segments and the gaps between them fall short of the bar's width, or pass it. */
export function unfilled(scene: Scene): number {
	const segments = segmentsOf(scene);
	if (segments.length === 0) return 0;
	const drawn = segments.reduce((sum, s) => sum + s.width, 0) + PARTING * (segments.length - 1);
	return Math.abs(drawn - scene.plot.width) / Math.max(1, scene.plot.width);
}

/** Every pair of neighbouring segments not parted by exactly the gap, or out of the bar. */
export function crowded(scene: Scene): string[] {
	const segments = segmentsOf(scene);
	const { plot } = scene;
	const slack = 1e-6 * Math.max(1, plot.width);
	return segments.flatMap((s, i) => {
		const before = segments[i - 1];
		const gap = before === undefined ? s.x - plot.x : s.x - (before.x + before.width);
		const owedGap = before === undefined ? 0 : PARTING;
		return Math.abs(gap - owedGap) <= slack ? [] : [`${String(s.key)} starts ${String(gap)} after`];
	});
}

/** The things the bar's segments stand for, in their order, with the colour each asks for. */
export function paintedOf(scene: Scene, parts: readonly PartRow[]): Painted[] {
	const byKey = new Map(parts.map((p) => [keyOf(p), p]));
	return segmentsOf(scene).map((s) => {
		const part = byKey.get(s.key ?? "");
		const other = part === undefined || otherGiven(part);
		return {
			keys: [s.key ?? ""],
			other,
			...(part === undefined ? {} : { slot: other ? undefined : part.slot, color: part.color }),
		};
	});
}

/** The keys of the parts given that no segment, no fold and no line names. */
export function unaccounted(scene: Scene, parts: readonly PartRow[]): string[] {
	// A chart that is its header and its words names its parts in its summary, which a law of its
	// own reads.
	if (pastWords(scene).length === 0) return [];
	const drawn = new Set(segmentsOf(scene).map((s) => s.key));
	const left = leftKeys(scene);
	return parts.map((p) => keyOf(p)).filter((key) => !drawn.has(key) && !left.has(key));
}

/** Two keys in a fixed order that does not hang on the reader's locale. */
const keyOrder = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The keys of the named segments in the order they owe: as given, or by value, largest first,
 * ties by key, so the same parts in any order draw alike.
 */
export function orderOwed(scene: Scene, given: Ordered): string[] {
	const named = namedOf(scene, given.parts);
	const ranked =
		given.sort === "value"
			? named.toSorted((a, b) => Number(b.value) - Number(a.value) || keyOrder(keyOf(a), keyOf(b)))
			: named;
	return ranked.map((p) => keyOf(p));
}

/** The keys of the named segments in the order drawn: Other's is no named part's, and is left out. */
export function orderDrawn(scene: Scene, given: Ordered): string[] {
	const keys = new Set(namedOf(scene, given.parts).map((p) => keyOf(p)));
	return segmentsOf(scene).flatMap((s) => (s.key !== undefined && keys.has(s.key) ? [s.key] : []));
}

/** A share as every chart writes one. */
const percent = percentText();

/** Every label whose share is not its segment's share of what the parts drawn add up to, never none. */
export function sharesOff(scene: Scene, given: Ordered): string[] {
	const shares = owed(scene, given.parts);
	const byKey = new Map(shares.map((d) => [d.key, d.value]));
	return labelShares(scene).flatMap(({ key, share }) => {
		const value = byKey.get(key ?? "");
		const wanted = value === undefined ? undefined : percent(edged(value, shares.length));
		return share === wanted ? [] : [`${String(key)} reads ${share}, owes ${String(wanted)}`];
	});
}

/**
 * A segment's share as it is owed at the edges. Every segment stands for parts with a length,
 * so its share is above zero: one too small for a number is owed the least one, as no number
 * above zero is written as none. And beside another segment it is under the whole: one that
 * rounds to the whole is owed the largest number under it, as a share under the whole is never
 * written as the whole.
 */
function edged(share: number, segments: number): number {
	if (share === 0) return Number.MIN_VALUE;
	return share === 1 && segments > 1 ? 1 - Number.EPSILON / 2 : share;
}

/** Each label's key and the share it writes: the first word of its line of numbers. */
const labelShares = (scene: Scene) =>
	scene.nodes.flatMap((node) =>
		node.kind === "text" && node.part === "share" && node.anchor === "middle"
			? [{ key: node.key, share: node.text.split(" ")[0] ?? "" }]
			: [],
	);

/**
 * The sentence a parts chart's summary ends on for its parts with no value, in the order given,
 * the first four named and the rest counted: "No value: A, B", or, when it writes shares (some
 * part has a length), "No value, not in the shares: A, B, C, D, and 2 more". None for none, or
 * for a measure that does not add up, which has no parts.
 */
export function missingSaid(given: {
	parts: readonly PartRow[];
	measure: { additive?: boolean };
}): string | undefined {
	const none = given.parts.filter((p) => !Number.isFinite(p.value)).map((p) => p.label);
	if (given.measure.additive === false || none.length === 0) return;
	const shared = given.parts.some((p) => valued(p));
	return `${shared ? "No value, not in the shares" : "No value"}: ${firstFour(none)}`;
}

/**
 * Names as a summary lists them: the first four, then how many more; parted by semicolons when
 * one holds a comma.
 */
function firstFour(names: readonly string[]): string {
	const named = names.slice(0, 4);
	const more = names.length > 4 ? [`and ${String(names.length - 4)} more`] : [];
	return [...named, ...more].join(named.some((name) => name.includes(",")) ? "; " : ", ");
}

/**
 * Every part given the reader's table does not carry exactly once: as a segment's stop, as a
 * row it carries with no mark (`hover.unseen`), or folded into Other (left out with a length),
 * whose stop names what it holds. A chart that is its header and its words says its parts in
 * its summary.
 */
export function unread(scene: Scene, parts: readonly PartRow[]): string[] {
	if (pastWords(scene).length === 0) return [];
	const stops = new Set(stopsOf(scene).map((stop) => stop.key));
	const unseen = new Set((scene.hover?.unseen ?? []).map((row) => row.key));
	const left = leftKeys(scene);
	return parts.flatMap((p) => {
		const key = keyOf(p);
		const places = [
			stops.has(key),
			unseen.has(key),
			left.has(key) && valued(p) && !unseen.has(key),
		];
		return places.filter(Boolean).length === 1 ? [] : [key];
	});
}
