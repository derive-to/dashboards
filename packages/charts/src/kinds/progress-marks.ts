import { arcPath } from "../marks/ring";
import { BAD } from "../scene/paint";
import type { Paint, SceneNode } from "../scene/types";
import { OTHER } from "../theme";
import type { ProgressLayout } from "./progress-layout";

// A progress ring's marks, and nothing else: a track the whole way round in Other's grey, which
// stands for the goal, and over it an arc in the chart's colour, which stands for the value. Past
// a goal that is a limit the arc is the bad colour, and the words say over.

/** What a progress ring's marks are drawn with: where they go, the chart's own colour, and whether the value is over a limit. */
export type ProgressAt = { layout: ProgressLayout; own: Paint; over: boolean };

/** How strong the track is: the goal is what the value is read against, so it stays behind it. */
const TRACK = 0.28;

/** The arc's colour: the chart's own, or the bad colour over a limit. */
export const colorOf = (at: Pick<ProgressAt, "own" | "over">): Paint => (at.over ? BAD : at.own);

/** The track, and the arc over it when the value is above zero. */
export function ringNodes(at: ProgressAt): SceneNode[] {
	const { ring, turn } = at.layout;
	const track: SceneNode = {
		kind: "path",
		part: "band",
		key: "goal",
		d: arcPath(ring),
		fill: OTHER,
		opacity: TRACK,
	};
	if (!(turn > 0)) return [track];
	const arc: SceneNode = {
		kind: "path",
		part: "bar",
		key: "value",
		d: arcPath({ ...ring, to: turn * 2 * Math.PI }),
		fill: colorOf(at),
	};
	return [track, arc];
}
