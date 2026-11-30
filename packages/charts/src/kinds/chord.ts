import { type Checked, checkInput, HEADER, keysOf } from "../data/clean";
import { type Kept, once } from "../data/remember";
import type { Env, Header, Measure, ValueIn } from "../data/types";
import { type AllWords, wordsOf } from "../data/words";
import { bare, headerNodes, whyBare } from "../layout/frame";
import { leftOf } from "../marks/more";
import type { Scene } from "../scene/types";
import { layoutOf, naturalOf } from "./chord-layout";
import { type ChordAt, chordNodes } from "./chord-marks";
import { describeChord, hoverOf } from "./chord-words";
import { cleaned, type ChordData as Given } from "./ring-data";
import { type Graph, graphOf, sizeOf } from "./ring-graph";
import { ringPaints } from "./ring-marks";

// A chord: among a few things, how much moves from each to each other, and who gains. Each thing
// is a piece of a ring, as long as what it sends and what it receives together. Each direction of
// a pair is its own ribbon, the same width at both ends, solid in its sender's colour: it touches
// the ring where it leaves and stops short of it where it arrives, so the eye tells which way it
// runs. Round a piece the ribbons' ends are ordered by where their partners sit, and a pair's two
// directions lie side by side. The largest ribbons are drawn first, each with a hairline of the
// surface round it, and a pointer finds the top one under it. A link from a thing to itself is
// no movement between things: it is not drawn, and the words say how much stayed. Names are set
// level beside the ring, right of its right half and left of its left, pushed apart where they
// would collide, each tied to its piece by a hairline; under each, in grey, what it sent and
// received, for every piece or for none. The six largest things take palette places; the rest
// are grey, each still a named piece of its own. Only for want of room (a piece too thin for a
// pointer, a name with no place) do the smallest fold into one Other, their links added up. It
// asks for a square up to a cap, and under the least a ring is drawn at it is its header and a
// reason. A measure that does not add up has no whole to cut: header and reason, as a flow. A
// link of zero, below zero or with no value has no ribbon: the words name it, and its cell of
// the reader's table, which is from by to, says what it is. Two links of one from and to are
// refused; a link back the way another came is its own link.

export type { ChordNode } from "./ring-data";

/** A chord or a loom as a host gives it: links of (from, to, value), each value a number, decimal text, or null. */
export type ChordData<V extends ValueIn = ValueIn> = Given<V>;

export type ChordOptions = Header & {
	measure: Measure;
	/**
	 * The palette place the largest thing takes, a whole number from 0 to 5; the next largest take
	 * the places after it, going round. A thing that brings its own place or colour keeps it.
	 */
	slot?: number;
};

/** The keys chordChart takes: any other is refused, with the one it most likely meant. */
const KEYS = keysOf<ChordOptions>({ ...HEADER, measure: true, slot: true });

/** Each chord as read and made a graph, while it holds what it held (`once`, by the data as checked): a resize reads it no more. */
const READ: Kept<Checked<ChordData>, Graph> = new WeakMap();

/** Why a chord draws nothing: as every kind says it, or that nothing moved when every link runs from a thing to itself. */
function whyOf(graph: Graph, adds: boolean, words: AllWords): string {
	const above = graph.links.length + graph.stays.length > 0;
	if (adds && above && graph.links.length === 0) return words.chord.unmoved;
	const has = { rows: graph.given > 0, whole: adds, values: graph.missing < graph.given, above };
	return whyBare(has, words);
}

/** How much moves among a few things, each to each other, as a ring of pieces joined by ribbons. */
export function chordChart(given: ChordData, options: ChordOptions, env: Env): Scene {
	const checked = checkInput({ what: "chord", data: given }, options, env, {
		known: KEYS,
		needs: ["measure"],
		slot: true,
	});
	const { measure } = options;
	const words = wordsOf(env);
	const graph = once(READ, checked, [words.other], () =>
		graphOf(cleaned(given), { apart: true, other: words.other }),
	);
	const adds = measure.additive !== false;
	const rule = { header: options, measure, words };
	// The height it asks for turns on its width alone, so a box can grow to it.
	const natural = adds ? naturalOf(graph, rule, env) : undefined;
	const asks = natural === undefined ? {} : { natural };
	// Asked only how tall it would be, it answers with its header and that height.
	if (env.sizing === true) return { ...bare(env, options, ""), ...asks };
	const layout = adds ? layoutOf(graph, rule, env) : undefined;
	const folded = layout?.graph.things.flatMap((thing) => thing.holds) ?? [];
	const shown = layout === undefined ? 0 : graph.things.length - folded.length;
	const summary = describeChord(graph, { measure, shown, adds });
	// With nothing to draw, or no room for a ring, the chart is its header and its words.
	if (layout === undefined)
		return { ...bare(env, options, summary, whyOf(graph, adds, words)), ...asks };
	const paints = ringPaints(graph.things, { start: options.slot ?? 0, size: sizeOf });
	const at: ChordAt = { layout, rule, paints, env };
	return {
		width: env.width,
		height: env.height,
		plot: layout.plot,
		...asks,
		summary,
		...leftOf(folded.map(({ key, label }) => ({ key, label }))),
		nodes: [...headerNodes(env, options), ...chordNodes(at)],
		hover: hoverOf(at, graph),
	};
}
