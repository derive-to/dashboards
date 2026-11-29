import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	type ChordData,
	chordChart,
	type Env,
	type Fill,
	OTHER,
	pairKey,
	type Scene,
	seriesPaint,
	type Value,
} from "../src/index";
import { envs, looks, plainRings, ringsGiven, settledRing, spacious } from "./ring-cases";
import { type Ends, misfound, outsidePlot, unalone, unfound, untabled } from "./ring-checks";
import { endTurn, foldOf, owedLinks, pieceTurn, ringOf } from "./ring-reads";
import { of, stopsOf } from "./scene";
import { sceneLaws } from "./scene-laws";

/**
 * A chord keeps every law of a chart, for any links: a few things or far more than fit, links
 * both ways and from a thing to itself, values missing, not finite, zero or below zero, any
 * palette place, any header, in any room. Its own laws, each read off the picture and held to
 * what the links given owe: each piece's turn is its share of all its thing sent and received
 * to and from the others; each ribbon's two ends are as wide as its link on that one scale, the
 * one leaving inside its sender's piece and touching the ring, the other inside its receiver's
 * and short of it; a ribbon wears its sender's colour; no link from a thing to itself is a
 * ribbon; every link between two things has a stop whose outline is its ribbon's edge, listed in
 * the order the ribbons are drawn, after the pieces; a stop stands with every mark of its own,
 * a piece with each ribbon at it and a ribbon with its two pieces, and each stop finds a mark;
 * every mark of the ring and every name lies inside the plot; every name has its amounts under
 * it or none does; every link given has a cell in the reader's table; the six largest things
 * that bring no colour of their own take the palette's places in turn, and the rest are grey;
 * and the picture is the same whatever order the links come in.
 */
type Given = {
	data: ChordData<Value>;
	env: Env;
	look: typeof looks extends fc.Arbitrary<infer T> ? T : never;
};

const chart = ({ data, env, look }: Given) =>
	chordChart(data, { ...look.header, measure: look.measure, slot: look.slot }, env);

const charts = fc.record({ data: ringsGiven, env: envs, look: looks });
/** A chord in a wide room, of a measure that adds up: it owes a ribbon to every link between two things above zero. */
const roomy = fc
	.record({ data: ringsGiven, env: spacious, look: looks })
	.filter((given) => given.look.measure.additive !== false);
const plain = fc.record({ data: plainRings, env: spacious, look: looks });

/** A chord keys a thing's piece by the thing alone, whichever end of a link it is. */
const SAME: Ends = { from: (key) => key, to: (key) => key };

/** Whether a chord has anything to draw: a measure that adds up, and a link between two things above zero. */
const some = ({ data, look }: Given) =>
	look.measure.additive !== false &&
	data.links.some((link) => {
		const value = link.value === null || !Number.isFinite(link.value) ? null : link.value;
		return link.from !== link.to && value !== null && value > 0;
	});

/**
 * The links a chord owes ribbons, and what each thing owes its piece: all it sent and received
 * to and from the others, each thing where the picture folded it.
 */
function owedOf(data: ChordData<Value>, into: (key: string) => string = (key) => key) {
	const links = owedLinks(data, into).filter((link) => link.from !== link.to);
	const sizes = new Map<string, number>();
	for (const link of links) {
		sizes.set(link.from, (sizes.get(link.from) ?? 0) + link.value);
		sizes.set(link.to, (sizes.get(link.to) ?? 0) + link.value);
	}
	return { links, sizes };
}

/** The pieces a chord drew, each with its turn round the ring, and the ring. */
function piecesOf(scene: Scene) {
	const paths = of(scene, "bar", "path");
	const ring = ringOf(paths.map((path) => path.d));
	const pieces = paths.map((path) => ({
		key: path.key ?? "",
		fill: path.fill,
		...pieceTurn(path.d, ring),
	}));
	return { ring, pieces };
}

/** How far a turn read off a picture may be from the true one, at a radius: each end is written to a tenth. */
const slack = (radius: number) => 0.45 / radius;

/** Each piece whose turn is not its share of all sent and received, with what it is and owes. */
function offShare(scene: Scene, data: ChordData<Value>): string[] {
	const { sizes } = owedOf(data, foldOf(scene));
	const { ring, pieces } = piecesOf(scene);
	const whole = [...sizes.values()].reduce((sum, size) => sum + size, 0);
	const turned = pieces.reduce((sum, piece) => sum + (piece.to - piece.from), 0);
	return pieces.flatMap((piece) => {
		const owed = ((sizes.get(piece.key) ?? 0) / whole) * turned;
		const off = Math.abs(piece.to - piece.from - owed);
		return off <= slack(ring.outer) * (1 + pieces.length)
			? []
			: [`${piece.key}: ${String(piece.to - piece.from)} for ${String(owed)}`];
	});
}

/** Each ribbon whose ends are not as wide as its link, or not inside its two pieces, at the radius each is owed. */
function offEnds(scene: Scene, data: ChordData<Value>): string[] {
	const { links, sizes } = owedOf(data, foldOf(scene));
	const { ring, pieces } = piecesOf(scene);
	const whole = [...sizes.values()].reduce((sum, size) => sum + size, 0);
	const turned = pieces.reduce((sum, piece) => sum + (piece.to - piece.from), 0);
	const at = new Map(pieces.map((piece) => [piece.key, piece]));
	const ribbons = new Map(of(scene, "link", "path").map((path) => [path.key, path.d]));
	return links.flatMap((link) => {
		const d = ribbons.get(pairKey(link.from, link.to)) ?? "";
		const leaves = endTurn(d, { ...ring, radius: ring.inner });
		const reaches = endTurn(d, { ...ring, radius: ring.inner - 4 });
		return [
			...endOff(leaves, {
				turn: (link.value / whole) * turned,
				piece: at.get(link.from),
				radius: ring.inner,
			}),
			...endOff(reaches, {
				turn: (link.value / whole) * turned,
				piece: at.get(link.to),
				radius: ring.inner,
			}),
		].map((why) => `${link.from} to ${link.to}: ${why}`);
	});
}

/** What is wrong with one end of a ribbon: missing, not as wide as owed, or outside its piece. */
function endOff(
	end: { from: number; to: number } | undefined,
	at: { turn: number; piece: { from: number; to: number } | undefined; radius: number },
): string[] {
	if (end === undefined || at.piece === undefined) return ["no end"];
	const give = slack(at.radius) * 2;
	const wide = Math.abs(end.to - end.from - at.turn) <= give;
	const within = end.from >= at.piece.from - give && end.to <= at.piece.to + give;
	return [...(wide ? [] : ["width"]), ...(within ? [] : ["outside its piece"])];
}

/** Each ribbon not in its sender's colour. */
function offColour(scene: Scene, data: ChordData<Value>): string[] {
	const { links } = owedOf(data, foldOf(scene));
	const fills = new Map(of(scene, "bar", "path").map((path) => [path.key, path.fill]));
	const ribbons = new Map(of(scene, "link", "path").map((path) => [path.key, path.fill]));
	return links.flatMap((link) => {
		const fill = ribbons.get(pairKey(link.from, link.to));
		return fill === fills.get(link.from) ? [] : [`${link.from} to ${link.to}`];
	});
}

/** The colour each thing owes: the palette's places in turn, largest first, ties by key; grey past six. */
function owedPaints(data: ChordData<Value>, slot: number): Map<string, string> {
	const { sizes } = owedOf(data);
	const ranked = [...sizes.entries()]
		.filter(([, size]) => size > 0)
		.toSorted(([a, x], [b, y]) => y - x || (a < b ? -1 : a > b ? 1 : 0));
	return new Map(ranked.map(([key], i) => [key, i < 6 ? seriesPaint(slot + i) : OTHER]));
}

describe("law: a chord", () => {
	sceneLaws(
		charts.map((given) => ({
			env: given.env,
			draw: () => chart(given),
			settled: () => chart({ ...given, data: settledRing(given.data) }),
			some: some(given),
		})),
	);

	it("turns each piece by its share of all its thing sent and received, to and from the others", () => {
		fc.assert(
			fc.property(roomy, (given) => {
				expect(offShare(chart(given), given.data)).toEqual([]);
			}),
		);
	});

	it("draws each ribbon as wide as its link at both ends, leaving its sender's piece and reaching its receiver's four pixels short", () => {
		fc.assert(
			fc.property(roomy, (given) => {
				expect(offEnds(chart(given), given.data)).toEqual([]);
			}),
		);
	});

	it("draws each ribbon in its sender's colour, and none from a thing to itself", () => {
		fc.assert(
			fc.property(roomy, (given) => {
				const scene = chart(given);
				expect(offColour(scene, given.data)).toEqual([]);
				const keys = new Set(of(scene, "link", "path").map((path) => path.key));
				const selves = given.data.links.filter(
					(link) => keys.has(pairKey(link.from, link.to)) && link.from === link.to,
				);
				expect(selves).toEqual([]);
			}),
		);
	});

	it("gives every link between two things a stop whose outline is its ribbon's edge, listed after the pieces in the order the ribbons are drawn", () => {
		fc.assert(
			fc.property(roomy, (given) => {
				const scene = chart(given);
				const { ring } = piecesOf(scene);
				expect(unfound(scene, { links: owedOf(given.data, foldOf(scene)).links, ring })).toEqual(
					[],
				);
				const pieces = of(scene, "bar", "path").map((path) => path.key);
				const ribbons = of(scene, "link", "path").map((path) => path.key);
				expect(stopsOf(scene).map((stop) => stop.key)).toEqual([...pieces, ...ribbons]);
			}),
			{ numRuns: 40 },
		);
	});

	it("finds each stop at each of its own values' spots: a ribbon's inside it and under no ribbon drawn after it, a piece's inside the piece", () => {
		fc.assert(
			fc.property(roomy, (given) => {
				expect(misfound(chart(given))).toEqual([]);
			}),
		);
	});

	it("stands each stop with its own marks: a piece with every ribbon at it, a ribbon with its two pieces, and each finds a mark", () => {
		fc.assert(
			fc.property(roomy, (given) => {
				const scene = chart(given);
				const { links } = owedOf(given.data, foldOf(scene));
				expect(unalone(scene, { links, ends: SAME })).toEqual([]);
			}),
		);
	});

	it("keeps every mark of the ring, every leader and every name inside its plot", () => {
		fc.assert(
			fc.property(charts, (given) => {
				expect(outsidePlot(chart(given), given.env.measure)).toEqual([]);
			}),
		);
	});

	it("writes the amounts under every name or under none", () => {
		fc.assert(
			fc.property(charts, (given) => {
				const scene = chart(given);
				const under = of(scene, "value", "text").length;
				expect([0, of(scene, "name", "text").length]).toContain(under);
			}),
		);
	});

	it("gives every link given a cell of the reader's table that says it", () => {
		fc.assert(
			fc.property(charts, (given) => {
				expect(untabled(chart(given), given.data)).toEqual([]);
			}),
		);
	});

	it("gives the palette's places to the largest things in turn, and leaves the rest grey", () => {
		fc.assert(
			fc.property(plain, (given) => {
				const scene = chart(given);
				const owed = owedPaints(given.data, given.look.slot);
				// Other, which holds the things too thin for a piece of their own, is grey.
				const worn = of(scene, "bar", "path").map((path): [string, Fill | undefined] => [
					path.key ?? "",
					path.fill,
				]);
				expect(worn).toEqual(worn.map(([key]) => [key, owed.get(key) ?? OTHER]));
			}),
		);
	});

	it("draws the same picture whatever order the links come in", () => {
		const reordered = charts.chain((given) =>
			fc
				.shuffledSubarray([...given.data.links], {
					minLength: given.data.links.length,
					maxLength: given.data.links.length,
				})
				.map((links) => ({ given, again: { ...given, data: { ...given.data, links } } })),
		);
		fc.assert(
			fc.property(reordered, ({ given, again }) => {
				expect(JSON.stringify(chart(again))).toBe(JSON.stringify(chart(given)));
			}),
		);
	});
});
