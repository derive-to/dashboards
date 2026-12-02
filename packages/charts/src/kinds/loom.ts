import { type Checked, checkInput, HEADER, keysOf } from "../data/clean";
import { type Kept, once } from "../data/remember";
import type { Env, Header, Measure } from "../data/types";
import { wordsOf } from "../data/words";
import { bare, headerNodes, whyBare } from "../layout/frame";
import { leftOf } from "../marks/more";
import type { Scene } from "../scene/types";
import type { Font, TextMeasurer } from "../text/measure";
import { seriesPaint } from "../theme";
import { layoutOf, naturalOf } from "./loom-layout";
import { type LoomAt, loomNodes } from "./loom-marks";
import { describeLoom, hoverOf } from "./loom-words";
import { type ChordData, cleaned } from "./ring-data";
import { type Graph, graphOf } from "./ring-graph";
import { ringPaints } from "./ring-marks";

// A loom: from each of these, how much goes to each of those, in one step. It is a ring cut down
// its middle and its halves pulled apart: what sends is a piece of the left half, as long as all
// it sends, and what receives a piece of the right, as long as all it receives, on one scale, so
// each link is a ribbon as wide where it leaves as where it arrives. Where the two sides name the
// same things they take one order, so what stayed runs across to its own height, and a link from
// a thing to itself is an ordinary ribbon. The six largest senders take palette places and the
// rest are grey; a thing on both sides wears one colour, and a ribbon between two things that
// each wear their own runs from its sender's colour to its receiver's. Names stand close round
// each half with what each sent or received under them where that costs little of the picture,
// and a word may name each side. It is read one thing at a time. It takes a chord's data, refuses
// what a chord refuses, says why it draws nothing as a chord does, and folds its smallest things
// into Other on both sides only for want of room.

export type LoomOptions = Header & {
	measure: Measure;
	/** A word over each side: "Last year", "This year". */
	fromLabel?: string;
	toLabel?: string;
	/**
	 * The palette place the largest sender takes, a whole number from 0 to 5; the next largest take
	 * the places after it, going round. A thing that brings its own place or colour keeps it.
	 */
	slot?: number;
};

/** The keys loomChart takes: any other is refused, with the one it most likely meant. */
const KEYS = keysOf<LoomOptions>({
	...HEADER,
	measure: true,
	fromLabel: true,
	toLabel: true,
	slot: true,
});

/** Each loom as read and made a graph, while it holds what it held (`once`, by the data as checked): a resize reads it no more. */
const READ: Kept<Checked<ChordData>, Graph> = new WeakMap();

function loomPaints(graph: Graph, start: number) {
	const paints = ringPaints(graph.things, {
		start,
		size: (thing) => thing.sent.value,
	});
	// Senders and receivers have separate palette books. Both may deliberately own slot zero.
	for (const thing of graph.things) {
		if (!thing.other && thing.tint.color === undefined && thing.tint.slot !== undefined)
			paints.set(thing.key, seriesPaint(thing.tint.slot));
	}
	return paints;
}

/** A draw can try many radii and folds. Each string has one width in each chart font. */
function measureOnce(measure: TextMeasurer): TextMeasurer {
	const fonts = new Map<Font, Map<string, number>>();
	return (text, font) => {
		const widths = fonts.get(font) ?? new Map<string, number>();
		const known = widths.get(text);
		if (known !== undefined) return known;
		const width = measure(text, font);
		widths.set(text, width);
		fonts.set(font, widths);
		return width;
	};
}

/** How much goes from each of some things to each of others, as two half rings joined by ribbons. */
export function loomChart(given: ChordData, options: LoomOptions, env: Env): Scene {
	const checked = checkInput({ what: "chord", data: given }, options, env, {
		known: KEYS,
		needs: ["measure"],
		slot: true,
	});
	const { measure, fromLabel, toLabel } = options;
	const words = wordsOf(env);
	const graph = once(READ, checked, [words.other], () =>
		graphOf(cleaned(given), { apart: false, other: words.other }),
	);
	const adds = measure.additive !== false;
	const rule = { header: options, measure, words, fromLabel, toLabel };
	// The height it asks for turns on its width alone, so a box can grow to it.
	const room = { ...env, measure: measureOnce(env.measure) };
	const natural = adds ? naturalOf(graph, rule, room) : undefined;
	const asks = natural === undefined ? {} : { natural };
	// Asked only how tall it would be, it answers with its header and that height.
	if (env.sizing === true) return { ...bare(env, options, ""), ...asks };
	const layout = adds ? layoutOf(graph, rule, room) : undefined;
	const folded = layout?.graph.things.flatMap((thing) => thing.holds) ?? [];
	const shown = layout === undefined ? 0 : graph.things.length - folded.length;
	const summary = describeLoom(graph, { measure, fromLabel, toLabel, shown, adds });
	if (layout === undefined) {
		const has = {
			rows: graph.given > 0,
			whole: adds,
			values: graph.missing < graph.given,
			above: graph.links.length > 0,
		};
		// With nothing to draw, or no room for the halves, the chart is its header and its words.
		return { ...bare(env, options, summary, whyBare(has, words)), ...asks };
	}
	const paints = loomPaints(graph, options.slot ?? 0);
	const at: LoomAt = { layout, rule, paints, env };
	return {
		width: env.width,
		height: env.height,
		plot: layout.plot,
		...asks,
		summary,
		...leftOf(folded.map(({ key, label }) => ({ key, label }))),
		nodes: [...headerNodes(env, options), ...loomNodes(at)],
		hover: hoverOf(at, graph),
	};
}
