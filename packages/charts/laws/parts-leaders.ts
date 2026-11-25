import type { Scene, TextMeasurer } from "../src/index";
import { segmentsOf } from "./parts-reads";
import { type Bounds, of, textBoxes } from "./scene";

// Readers of a parts chart's leaders, for its laws: where each starts and ends, which label it
// leaves, and whether it meets another leader or runs through a text. Read off the picture
// alone, so a leader drawn to the wrong segment, or across another, is found whatever the code
// meant.

/** A point of a leader. */
type Point = { x: number; y: number };
/** A straight piece of a leader, across or down. */
type Piece = { from: Point; to: Point };

/** A leader's points, in order. */
const pointsOf = (d: string): Point[] =>
	[...d.matchAll(/[ML](-?[\d.]+),(-?[\d.]+)/gu)].map((m) => ({ x: Number(m[1]), y: Number(m[2]) }));

/** Each leader as its points. */
const leaders = (scene: Scene) => of(scene, "leader", "path").map((path) => pointsOf(path.d));

/** A leader's straight pieces. */
const piecesOf = (points: readonly Point[]): Piece[] =>
	points.slice(1).map((to, i) => ({ from: points[i] ?? to, to }));

/** The box a piece spans. */
const spanOf = (p: Piece): Bounds => ({
	left: Math.min(p.from.x, p.to.x),
	right: Math.max(p.from.x, p.to.x),
	top: Math.min(p.from.y, p.to.y),
	bottom: Math.max(p.from.y, p.to.y),
});

/** Whether two boxes meet, a hair of room aside (`hair` below zero asks for that much overlap). */
const touching = (a: Bounds, b: Bounds, hair: number) =>
	a.left <= b.right + hair &&
	b.left <= a.right + hair &&
	a.top <= b.bottom + hair &&
	b.top <= a.bottom + hair;

/** The labels' lines of numbers, each with its box and its key. */
function labelBoxes(scene: Scene, measure: TextMeasurer) {
	const labels = of(scene, "share", "text").filter((t) => t.anchor === "middle");
	const boxes = textBoxes({ ...scene, nodes: labels }, measure);
	return labels.map((t, i) => ({ key: t.key, box: boxes[i]?.box }));
}

/** The key of the label a leader leaves: the one whose numbers it starts just under. */
const labelOver = (labels: ReturnType<typeof labelBoxes>, start: Point) =>
	labels.find(
		({ box }) =>
			box !== undefined &&
			start.x >= box.left - 0.5 &&
			start.x <= box.right + 0.5 &&
			start.y >= box.bottom &&
			start.y <= box.bottom + 4,
	)?.key;

/** Every leader that does not run from under a label to the top of that label's own segment. */
export function leadersAstray(scene: Scene, measure: TextMeasurer): string[] {
	const segments = segmentsOf(scene);
	const labels = labelBoxes(scene, measure);
	return leaders(scene).flatMap((points) => {
		const start = points[0];
		const end = points.at(-1);
		if (start === undefined || end === undefined) return ["an empty leader"];
		const key = labelOver(labels, start);
		// Parts that share a key are told apart by nothing a leader carries: any of them is its own.
		const on = segments.some(
			(own) =>
				key !== undefined &&
				own.key === key &&
				end.x >= own.x - 0.1 &&
				end.x <= own.x + own.width + 0.1 &&
				Math.abs(end.y - own.y) <= 0.1,
		);
		return on ? [] : [`a leader from ${String(key)} ends at ${String(end.x)},${String(end.y)}`];
	});
}

/** Every two leaders that cross or touch: each must be followed alone from its label to its segment. */
export function leadersCrossing(scene: Scene): string[] {
	const all = leaders(scene).map((points) => piecesOf(points));
	return all.flatMap((a, i) =>
		all.slice(i + 1).flatMap((b, j) => {
			const meet = a.some((p) => b.some((q) => touching(spanOf(p), spanOf(q), 0.05)));
			return meet ? [`leaders ${String(i)} and ${String(i + j + 1)} meet`] : [];
		}),
	);
}

/** Every leader that runs through a text: a label's, a name's or a number's in the table, the total. */
export function leadersThroughText(scene: Scene, measure: TextMeasurer): string[] {
	const texts = textBoxes(scene, measure).filter((t) => t.part !== "header");
	return leaders(scene).flatMap((points) =>
		piecesOf(points).flatMap((piece) =>
			texts
				.filter(({ box }) => touching(spanOf(piece), box, -0.5))
				.map((t) => `a leader runs through "${t.text}"`),
		),
	);
}
