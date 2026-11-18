import { INK, type Measure, type Points, type Scene, SURFACE, type TimeTable } from "../src/index";
import { flat, of } from "./scene";
import { owedPaints } from "./scene-paints";
import { arrowFor, paintFor, palette, percentRead, wayAsWritten, wayIn } from "./scene-reads";

// What the laws of a stat read off its scene, worked out from the scene and the options alone:
// its change line's head (its arrow and how far) and the colour it is drawn in, the head its
// two numbers owe, and the colours its course wears.

/** A change line's head as drawn: its arrow and how far, and the colour it is set in. */
export type Head = { text: string; fill: string | undefined };

/** The head of each change line a scene draws: its words before what it is read against. */
export const changeHeads = (scene: Scene): Head[] =>
	of(scene, "change", "text").map((node) => ({
		text: node.runs?.[0]?.text ?? node.text,
		fill: node.runs?.[0]?.fill,
	}));

/** Every head set in a colour other than the one its own arrow owes: a grey "↑", a green "→". */
export const miscoloured = (heads: readonly Head[], better: Measure["better"]): string[] =>
	heads.flatMap((head) =>
		// A change's words are ink where the measure says neither way is better.
		head.fill === paintFor(wayIn(head.text), better, INK)
			? []
			: [`${head.text} in ${String(head.fill)}`],
	);

/** What a stat's change is read from: its two numbers, its measure, and the host's points writer. */
export type Change = {
	value: number;
	against: number;
	measure: Pick<Measure, "share" | "text">;
	points?: Points | undefined;
};

/**
 * The head a stat's change owes, worked out from its two numbers alone, never from what the
 * chart wrote: its arrow for the way it went, then how far. A share's change is in the host's
 * points when it gives a writer (its arrow alone when it gives none), by the shared rule
 * (`wayAsWritten`). Any other measure's is the percent of what it is read against, which nothing
 * can be a percent of when that is zero or below (its arrow alone); it went the way its two
 * numbers read, and no way when that percent reads as the percent of none. A change that went
 * no way is the level arrow alone: no amount beside it.
 */
export function headOwed(change: Change): string {
	const { value, against, measure, points } = change;
	const size = Math.abs(value - against);
	if (measure.share === true) {
		const went = wayAsWritten(against, value, measure, points);
		return went === 0 || points === undefined
			? arrowFor(went)
			: `${arrowFor(went)} ${points(size)}`;
	}
	const percent = against > 0 ? percentRead(size / against) : undefined;
	const way = percent === percentRead(0) ? 0 : wayAsWritten(against, value, measure);
	return way === 0 || percent === undefined ? arrowFor(way) : `${arrowFor(way)} ${percent}`;
}

/**
 * Every colour a stat's course wears that it does not owe: its line and its dots wear the colour
 * its series brings (Other's grey for Other), else the palette's at the stat's own `slot` (the
 * first place when it has none), never the palette's at the series' slot.
 */
export function courseOff(scene: Scene, table: TimeTable | undefined, slot?: number): string[] {
	const series = table?.series[0];
	const [owed = ""] = owedPaints(
		[{ keys: [], color: series?.color, other: series?.other }],
		palette(slot ?? 0),
	);
	const worn = flat(scene.nodes).flatMap((node) => {
		if (node.kind === "path" && node.part === "line") return [node.stroke];
		// A hollow dot wears its colour in its stroke, the surface inside it.
		if (node.kind === "circle") return [node.fill === SURFACE ? node.stroke : node.fill];
		return [];
	});
	return worn.flatMap((paint) => (paint === owed ? [] : [`${String(paint)}, not ${owed}`]));
}
