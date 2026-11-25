import { ENGLISH, type Env, type Scene, SURFACE } from "../src/index";
import { of, reaches, textBoxes } from "./scene";
import { dots } from "./swarm-dots";

// What the laws of a swarm read of the key to its dots' sizes, in the line under its axis: two
// dots, each with its value after it, then the size's name; and, when some dot is hollow (a
// point with no size), a ring and the words for it, or those words alone.

/** The least radius of a sized dot, as the laws state it. */
const LEAST = 2.5;
/** How much wider a key's larger dot is than its smaller, at least, as the laws state it. */
const APART = 2;

/** How far a circle reaches past its centre: its radius and the half of its stroke outside it. */
const reachOf = (circle: { r: number; strokeWidth?: number | undefined }) =>
	circle.r + (circle.strokeWidth ?? 0) / 2;

/** Whether a circle is hollow: filled with the surface, ringed in its colour. */
const hollow = (circle: { fill?: unknown }) => circle.fill === SURFACE;

/** Every word of the line under the axis, each whole as written before any cut. */
const footWords = (scene: Scene) =>
	of(scene, "more", "text")
		.map((text) => text.full ?? text.text)
		.join(" · ");

/**
 * Every way a swarm's key says, or does not say, what a hollow dot is: a sized swarm that draws
 * one and writes its key says so, with a ring of its own and the words after it or in words
 * alone; one that draws none does not.
 */
function ringAstray(scene: Scene, at: { env: Env; name: string }): string[] {
	const { name } = at;
	const ring = (at.env.words?.ringNoSize ?? ENGLISH.ringNoSize)(name);
	const owed = scene.summary.includes("sized by") && dots(scene).some((d) => hollow(d));
	const words = footWords(scene);
	if (!words.includes(name)) return [];
	const said = of(scene, "legend", "circle").some((d) => hollow(d)) || words.includes(ring);
	if (owed === said) return [];
	return [owed ? "a hollow dot its key does not name" : "a ring in a key with no hollow dot"];
}

/** Every way a key's mark lies on a word or on a dot of the chart. */
function keyOver(scene: Scene, env: Env): string[] {
	const boxes = textBoxes(scene, env.measure);
	const marks = dots(scene);
	return of(scene, "legend", "circle").flatMap((d) => [
		...boxes
			.filter((t) => reaches(t.box, { x: d.cx, y: d.cy, r: reachOf(d) }))
			.map((t) => `a key mark under "${t.text}"`),
		...marks
			.filter((m) => Math.hypot(m.cx - d.cx, m.cy - d.cy) < reachOf(m) + reachOf(d))
			.map((m) => `a key mark on the dot of ${String(m.key)}`),
	]);
}

/**
 * Every way a swarm's key to its sizes breaks "two dots told apart, no smaller than a sized dot
 * may be and no larger than the chart's largest, the size's name written after them, a ring
 * only when a dot is hollow, each mark clear of every word and of every dot of the chart; and
 * only on a swarm that says it is sized".
 */
export function keyAstray(scene: Scene, at: { env: Env; name: string }): string[] {
	const key = of(scene, "legend", "circle");
	const filled = key.filter((d) => !hollow(d));
	const largest = Math.max(...dots(scene).map((d) => d.r));
	const [small = 0, large = 0] = filled.map((d) => d.r).toSorted((a, b) => a - b);
	const named = textBoxes(scene, at.env.measure).some(
		(t) => t.part === "more" && t.text.startsWith(at.name),
	);
	const sizes =
		filled.length === 0
			? []
			: [
					...(filled.length === 2 ? [] : [`a key of ${String(filled.length)} dots`]),
					...filled
						.filter((d) => d.r < LEAST - 1e-9 || d.r > largest + 1e-9)
						.map((d) => `a key dot of radius ${String(d.r)}, off the chart's sizes`),
					...(large - small >= APART - 1e-9 ? [] : ["two key dots alike"]),
					...(named ? [] : [`no "${at.name}" after the key`]),
				];
	return [
		...(key.length === 0 || scene.summary.includes("sized by")
			? []
			: ["a key on a swarm that is not sized"]),
		...sizes,
		...keyOver(scene, at.env),
		...ringAstray(scene, at),
	];
}
