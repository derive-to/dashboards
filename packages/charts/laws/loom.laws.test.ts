import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	type ChordData,
	type Env,
	fillPaint,
	loomChart,
	OTHER,
	pairKey,
	type Scene,
	type Value,
} from "../src/index";
import { envs, looks, ringsGiven, settledRing, spacious } from "./ring-cases";
import { type Ends, misfound, outsidePlot, unalone, unfound, untabled } from "./ring-checks";
import { endTurn, foldOf, type Owed, owedLinks, pieceTurn, ringOf } from "./ring-reads";
import { of, stopsOf } from "./scene";
import { sceneLaws } from "./scene-laws";

/**
 * A loom keeps every law of a chart, for any links: a few things or far more than fit, links
 * both ways and from a thing to itself, values missing, not finite, zero or below zero, any
 * palette place, any header, in any room. Its own laws, each read off the picture and held to
 * what the links given owe: each piece of the left half turns by what its thing sent and each of
 * the right by what its thing received, on one scale; each ribbon's two ends are as wide as its
 * link on that scale, each inside its own piece; a thing on both sides wears one colour on both,
 * and where any thing is on both sides the things stand in one order down both, else each side
 * stands largest at the top; a ribbon wears its sender's colour where it starts; every link has a
 * stop whose outline is its ribbon's edge, listed after the pieces in the order the ribbons are
 * drawn; a stop stands with every mark of its own and finds one; every mark of the halves and
 * every name lies inside the plot; every link given has a cell of the reader's table; and the
 * picture is the same whatever order the links come in.
 */
type Given = {
	data: ChordData<Value>;
	env: Env;
	look: typeof looks extends fc.Arbitrary<infer T> ? T : never;
};

const chart = ({ data, env, look }: Given) =>
	loomChart(
		data,
		{ ...look.header, measure: look.measure, slot: look.slot, fromLabel: "Then", toLabel: "Now" },
		env,
	);

const charts = fc.record({ data: ringsGiven, env: envs, look: looks });
/** A loom in a wide room, of a measure that adds up: it owes a ribbon to every link above zero. */
const roomy = fc
	.record({ data: ringsGiven, env: spacious, look: looks })
	.filter((given) => given.look.measure.additive !== false);

/** A loom keys a thing's piece on the left by the thing, and on the right apart from it. */
const SIDES: Ends = { from: (key) => key, to: (key) => pairKey("", key) };

/** Whether a loom has anything to draw: a measure that adds up, and a link above zero. */
const some = ({ data, look }: Given) =>
	look.measure.additive !== false &&
	data.links.some((link) => link.value !== null && Number.isFinite(link.value) && link.value > 0);

/** The links a loom owes ribbons, and what each thing sent and received, each thing where the picture folded it. */
function owedOf(data: ChordData<Value>, into: (key: string) => string) {
	const links = owedLinks(data, into);
	const sent = new Map<string, number>();
	const received = new Map<string, number>();
	for (const link of links) {
		sent.set(link.from, (sent.get(link.from) ?? 0) + link.value);
		received.set(link.to, (received.get(link.to) ?? 0) + link.value);
	}
	const total = links.reduce((sum, link) => sum + link.value, 0);
	return { links, sent, received, total };
}

/** One half's pieces, each with its thing's key, its colour and its turn round the half's own middle, and that half. */
function halfOf(scene: Scene, side: "left" | "right") {
	const paths = of(scene, "bar", "path").filter(
		(path) => (path.key ?? "").startsWith("0:") === (side === "right"),
	);
	const ring = ringOf(paths.map((path) => path.d));
	const pieces = paths.map((path) => ({
		key: side === "right" ? (path.key ?? "").slice(2) : (path.key ?? ""),
		fill: path.fill,
		...pieceTurn(path.d, ring),
	}));
	return { ring, pieces };
}

/** How far a turn read off a picture may be from the true one, at a radius: each end is written to a tenth. */
const slack = (radius: number) => 0.45 / radius;

/** The turn the scale of both halves gives an amount: all the left turns, shared out by what was sent. */
function scaleOf(scene: Scene, owed: ReturnType<typeof owedOf>) {
	const left = halfOf(scene, "left").pieces;
	const turned = left.reduce((sum, piece) => sum + (piece.to - piece.from), 0);
	return (amount: number) => (amount / owed.total) * turned;
}

/** Each piece whose turn is not what its thing sent (on the left) or received (on the right), on the one scale. */
function offShare(scene: Scene, data: ChordData<Value>): string[] {
	const owed = owedOf(data, foldOf(scene));
	const turn = scaleOf(scene, owed);
	return (["left", "right"] as const).flatMap((side) => {
		const { ring, pieces } = halfOf(scene, side);
		const amounts = side === "left" ? owed.sent : owed.received;
		return pieces.flatMap((piece) => {
			const off = Math.abs(piece.to - piece.from - turn(amounts.get(piece.key) ?? 0));
			return off <= slack(ring.outer) * (2 + pieces.length) ? [] : [`${side} ${piece.key}`];
		});
	});
}

/** Each ribbon whose ends are not as wide as its link on the one scale, or not inside their pieces. */
function offEnds(scene: Scene, data: ChordData<Value>): string[] {
	const owed = owedOf(data, foldOf(scene));
	const turn = scaleOf(scene, owed);
	const halves = { left: halfOf(scene, "left"), right: halfOf(scene, "right") };
	const ribbons = new Map(of(scene, "link", "path").map((path) => [path.key, path.d]));
	return owed.links.flatMap((link) => {
		const d = ribbons.get(pairKey(link.from, link.to)) ?? "";
		return (["left", "right"] as const).flatMap((side) => {
			const { ring, pieces } = halves[side];
			const end = endTurn(d, { ...ring, radius: ring.inner });
			const piece = pieces.find((one) => one.key === (side === "left" ? link.from : link.to));
			return endOff(end, { turn: turn(link.value), piece, radius: ring.inner }).map(
				(why) => `${link.from} to ${link.to}, ${side}: ${why}`,
			);
		});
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

/** The things down a half, top first: down the left the angle falls, down the right it rises. */
const downOf = (scene: Scene, side: "left" | "right") =>
	halfOf(scene, side)
		.pieces.toSorted((a, b) => (side === "left" ? b.from - a.from : a.from - b.from))
		.map((piece) => piece.key);

/** Whether a thing is on both sides: it sent and it received. */
const both = (owed: ReturnType<typeof owedOf>, key: string) =>
	(owed.sent.get(key) ?? 0) > 0 && (owed.received.get(key) ?? 0) > 0;

/** What is wrong with the order down the two sides: shared things out of one order, or a side not largest first. */
function offOrder(scene: Scene, data: ChordData<Value>): string[] {
	const owed = owedOf(data, foldOf(scene));
	const left = downOf(scene, "left");
	const right = downOf(scene, "right");
	const other = pairKey("other", "");
	if ([...owed.sent.keys()].some((key) => both(owed, key))) {
		const shared = (list: readonly string[]) => list.filter((key) => both(owed, key));
		return shared(left).join() === shared(right).join() ? [] : ["one order"];
	}
	const largest = (list: readonly string[], amounts: ReadonlyMap<string, number>) =>
		list
			.filter((key) => key !== other)
			.every(
				(key, i, all) => i === 0 || (amounts.get(all[i - 1] ?? "") ?? 0) >= (amounts.get(key) ?? 0),
			);
	return [
		...(largest(left, owed.sent) ? [] : ["left largest first"]),
		...(largest(right, owed.received) ? [] : ["right largest first"]),
	];
}

/** Each thing on both sides that wears two colours, and each ribbon that does not start in its sender's colour. */
function offColour(scene: Scene, data: ChordData<Value>): string[] {
	const owed = owedOf(data, foldOf(scene));
	const fills = new Map(of(scene, "bar", "path").map((path) => [path.key, path.fill]));
	const twice = [...owed.sent.keys()].filter(
		(key) => both(owed, key) && fills.get(key) !== fills.get(pairKey("", key)),
	);
	const ribbons = new Map(of(scene, "link", "path").map((path) => [path.key, path.fill]));
	const unsent = owed.links.filter((link) => {
		const fill = ribbons.get(pairKey(link.from, link.to));
		return fill === undefined || fillPaint(fill) !== fills.get(link.from);
	});
	return [...twice, ...unsent.map((link: Owed) => `${link.from} to ${link.to}`)];
}

describe("law: a loom", () => {
	sceneLaws(
		charts.map((given) => ({
			env: given.env,
			draw: () => chart(given),
			settled: () => chart({ ...given, data: settledRing(given.data) }),
			some: some(given),
		})),
	);

	it("turns each piece of the left by what its thing sent and of the right by what it received, on one scale", () => {
		fc.assert(
			fc.property(roomy, (given) => {
				expect(offShare(chart(given), given.data)).toEqual([]);
			}),
		);
	});

	it("draws each ribbon as wide as its link at both ends, each inside its own piece", () => {
		fc.assert(
			fc.property(roomy, (given) => {
				expect(offEnds(chart(given), given.data)).toEqual([]);
			}),
		);
	});

	it("stands the things in one order down both sides where any is on both, else each side largest at the top", () => {
		fc.assert(
			fc.property(roomy, (given) => {
				const unlisted = { ...given, data: { links: given.data.links } };
				expect(offOrder(chart(unlisted), unlisted.data)).toEqual([]);
			}),
		);
	});

	it("gives a thing on both sides one colour, and starts each ribbon in its sender's", () => {
		fc.assert(
			fc.property(roomy, (given) => {
				expect(offColour(chart(given), given.data)).toEqual([]);
			}),
		);
	});

	it("gives every link a stop whose outline is its ribbon's edge, listed after the pieces in the order the ribbons are drawn", () => {
		fc.assert(
			fc.property(roomy, (given) => {
				const scene = chart(given);
				const { ring } = halfOf(scene, "left");
				const { links } = owedOf(given.data, foldOf(scene));
				expect(unfound(scene, { links, ring })).toEqual([]);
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
				expect(unalone(scene, { links, ends: SIDES })).toEqual([]);
			}),
		);
	});

	it("keeps every mark of the halves, every leader and every name inside its plot", () => {
		fc.assert(
			fc.property(charts, (given) => {
				expect(outsidePlot(chart(given), given.env.measure)).toEqual([]);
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

	it("writes the amounts under every name or under none", () => {
		fc.assert(
			fc.property(charts, (given) => {
				const scene = chart(given);
				// A wrapped name draws two lines with the same key and one amount.
				const names = new Set(of(scene, "name", "text").map((node) => node.key));
				const amounts = of(scene, "value", "text").map((node) => node.key);
				if (amounts.length > 0) expect(amounts).toEqual([...names]);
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

	it("leaves a receiver that sends nothing grey, unless it brings a colour of its own", () => {
		fc.assert(
			fc.property(roomy, (given) => {
				const scene = chart(given);
				const owed = owedOf(given.data, foldOf(scene));
				const fills = new Map(of(scene, "bar", "path").map((path) => [path.key, path.fill]));
				const toned = new Set(
					(given.data.nodes ?? []).flatMap((node) =>
						node.color === undefined && node.slot === undefined ? [] : [node.key],
					),
				);
				const greys = [...owed.received.keys()]
					.filter((key) => !owed.sent.has(key) && !toned.has(key))
					.filter((key) => fills.has(pairKey("", key)) && fills.get(pairKey("", key)) !== OTHER);
				expect(greys).toEqual([]);
			}),
		);
	});
});
