import {
	type Fill,
	fillPaint,
	OTHER,
	pairKey,
	type Scene,
	type SceneNode,
	SURFACE,
} from "../src/index";
import { flat, of, stopsOf } from "./scene";

// The palette rule as the laws state it, apart from `src`: the colour a slot is drawn in, the
// place each of several slotted things takes, and the colours a scene's marks must wear for the
// things they stand for. Every kind's law of colour reads it here.

/** How many colours the palette has: past the last, its places go round again. */
const SIX = 6;

/**
 * Where a slot stands in the palette, from 0 to 5: the slot floored, then taken round the six
 * (below zero too: -1 is the last); the first place for a slot that is not a finite number.
 */
const placeAt = (slot: number) =>
	Number.isFinite(slot) ? ((Math.floor(slot) % SIX) + SIX) % SIX : 0;

/** The colour a palette slot is drawn in: `--dd-series-1` to `--dd-series-6`. */
export const palette = (slot: number) => `--dd-series-${String(placeAt(slot) + 1)}`;

/** The first place in the palette no slot has taken, if one is left. */
const freeOf = (taken: ReadonlySet<number>) =>
	Array.from({ length: SIX }, (_v, i) => i).find((place) => !taken.has(place));

/**
 * The colour each of several slotted things takes, in the things' order: nothing for a thing
 * with no slot. A thing takes its slot's place; when two slots would take one place (a palette
 * apart), the lowest slot keeps it, and the other takes the first place no slot has taken.
 * Only past the palette's six do two things share a colour. Slots are ranked as numbers, an
 * endless one below or above every other, and one that is not a number as 0, the first place's
 * slot. Two slots alike take places in the things' order.
 */
export function placed(slots: readonly (number | undefined)[]): (string | undefined)[] {
	const read = (slot: number) => (Number.isNaN(slot) ? 0 : slot);
	const order = slots
		.flatMap((slot, at) => (slot === undefined ? [] : [{ at, slot: read(slot) }]))
		.toSorted((a, b) => a.slot - b.slot || a.at - b.at);
	const taken = new Set<number>();
	const kept = order.filter(({ slot }) => {
		const fresh = !taken.has(placeAt(slot));
		taken.add(placeAt(slot));
		return fresh;
	});
	const places = new Map(kept.map(({ at, slot }) => [at, placeAt(slot)]));
	for (const { at, slot } of order.filter((one) => !kept.includes(one))) {
		const free = freeOf(taken) ?? placeAt(slot);
		taken.add(free);
		places.set(at, free);
	}
	return slots.map((_slot, at) => {
		const place = places.get(at);
		return place === undefined ? undefined : palette(place);
	});
}

/**
 * A thing a scene draws in a colour of its own: the keys of the marks that stand for it (a
 * group so keyed is its marks, and a stop's item so keyed is its value), its slot, the colour it
 * brings, and whether it is Other.
 */
export type Painted = {
	keys: readonly string[];
	slot?: number | undefined;
	color?: string | undefined;
	other?: boolean | undefined;
	/**
	 * Drawn as grey context (a line out of focus): it wears the quiet grey whatever it brings,
	 * and keeps its place in the palette, so a thing in colour beside it wears what it would
	 * wear were they all in colour.
	 */
	quiet?: boolean | undefined;
};

/**
 * The colour each thing owes, in the things' order: its own, else Other's grey, else its slot's
 * place (`placed`), else `own` when the chart has a colour of its own; with none, each thing
 * with no slot and no colour of its own takes the first place still free, in order, the places
 * going round past the palette's six. A thing drawn as grey context (`quiet`) owes the quiet
 * grey, after it has taken its place.
 */
export function owedPaints(things: readonly Painted[], own?: string): string[] {
	const slots = placed(things.map((one) => (one.other === true ? undefined : one.slot)));
	const taken = new Set(slots.flatMap((paint) => (paint === undefined ? [] : [paint])));
	let unslotted = 0;
	const inColour = things.map((one, i) => {
		const given = one.color ?? (one.other === true ? OTHER : slots[i]);
		if (given !== undefined) return given;
		if (own !== undefined) return own;
		const free = Array.from({ length: SIX }, (_v, at) => palette(at)).find((p) => !taken.has(p));
		const paint = free ?? palette(unslotted);
		taken.add(paint);
		unslotted += 1;
		return paint;
	});
	return inColour.map((paint, i) => (things[i]?.quiet === true ? OTHER : paint));
}

/** The colour of a fill: its own, or the one a wash fades down from. */
const colourOf = (fill: Fill) => fillPaint(fill);

/**
 * The parts of a picture that stand for no one thing, though they may sit in a thing's group or
 * carry its key: a plot's hairlines and zero line, the levels and moments it is read against,
 * and the tick a bar is read against. Their colours are the house's, not the thing's.
 */
const CHROME: ReadonlySet<string> = new Set(["grid", "zero", "reference", "event", "against"]);

/** Every colour some marks are drawn in, a fill and a stroke: a text is set in ink, not its thing's colour. */
export const paintsIn = (nodes: readonly SceneNode[]): string[] =>
	flat(nodes).flatMap((n) => {
		if (n.kind === "text" || CHROME.has(n.part ?? "")) return [];
		const fill = "fill" in n && n.fill !== undefined ? [colourOf(n.fill)] : [];
		return [...fill, ...("stroke" in n && n.stroke !== undefined ? [n.stroke] : [])];
	});

/**
 * The colours a scene's marks wear for some keys: the marks that carry one, and the marks in a
 * group that does; a legend's swatches too.
 */
function marksWear(scene: Scene, keys: ReadonlySet<string>): string[] {
	const marks = flat(scene.nodes).filter((n) => n.key !== undefined && keys.has(n.key));
	const groups = of(scene, "series", "group").filter((g) => g.key !== undefined && keys.has(g.key));
	return [...paintsIn(marks), ...groups.flatMap((g) => paintsIn(g.children))];
}

/**
 * The colours a scene's marks wear, by key: as `marksWear` reads them, a legend's swatches left
 * out where `swatches` is false. The picture is walked once for every key: a crowded swarm has
 * thousands, and walking it for each took seconds.
 */
function wornByKey(scene: Scene, swatches = true): (key: string) => readonly string[] {
	const worn = new Map<string, string[]>();
	const wears = (key: string | undefined, paints: readonly string[]) => {
		if (key === undefined) return;
		const had = worn.get(key);
		if (had === undefined) worn.set(key, [...paints]);
		else had.push(...paints);
	};
	for (const n of flat(scene.nodes))
		if (swatches || n.part !== "legend") wears(n.key, paintsIn([n]));
	for (const g of of(scene, "series", "group")) wears(g.key, paintsIn(g.children));
	return (key) => worn.get(key) ?? [];
}

/**
 * The colours a pointer is shown for some keys: where a scene's stops are its things (a row, a
 * cell, a dot: `byStop`), every item of a thing's stop; else (a stop is a bucket) the items
 * that carry a key of the thing's.
 */
function itemsWear(scene: Scene, keys: ReadonlySet<string>, byStop: boolean): string[] {
	return stopsOf(scene).flatMap((stop) =>
		stop.items
			.filter((item) => (byStop ? keys.has(stop.key) : keys.has(item.key)))
			.map((item) => item.color),
	);
}

/**
 * Every colour a scene draws a thing in that the laws' own palette rule does not owe it
 * (`owedPaints`), the surface a mark is ringed or edged with aside: by its first key, the colour
 * worn and the one owed. Rule 60: colour is held to the data in the picture, in every kind, on
 * the thing's marks and on what a pointer is shown for it.
 */
export function paintsOff(scene: Scene, things: readonly Painted[], own?: string): string[] {
	const owed = owedPaints(things, own);
	const all = new Set(things.flatMap((thing) => thing.keys));
	const byStop = stopsOf(scene).some((stop) => all.has(stop.key));
	return things.flatMap((thing, i) => {
		const keys = new Set(thing.keys);
		return [...marksWear(scene, keys), ...itemsWear(scene, keys, byStop)]
			.filter((paint) => paint !== owed[i] && paint !== SURFACE)
			.map((paint) => `${String(thing.keys[0])} is ${paint}, not ${String(owed[i])}`);
	});
}

/**
 * Every value a pointer is shown in a colour none of its marks wears: an item's swatch is the
 * colour of the mark it is about (its stop's, its own key's, or its own at its stop), so a
 * tooltip never says another colour than the picture. A value with no keyed mark to read is
 * not judged. A legend's swatch stands for an item, never for a stop: a stack's row may share a
 * key with a part, whose swatch is the part's.
 */
export function swatchesOff(scene: Scene): string[] {
	const [wearing, unlisted] = [wornByKey(scene), wornByKey(scene, false)];
	return stopsOf(scene).flatMap((stop) =>
		stop.items.flatMap((item) => {
			const pair = pairKey(item.key, stop.key);
			const worn = [...wearing(item.key), ...wearing(pair), ...unlisted(stop.key)];
			return worn.length === 0 || worn.includes(item.color)
				? []
				: [`${stop.key} ${item.key} is shown ${item.color}, drawn ${worn.join(" ")}`];
		}),
	);
}
