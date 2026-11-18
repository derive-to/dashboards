import type { Env, Series, TimeTable } from "../data/types";
import { wordsOf } from "../data/words";
import { seriesLine } from "../marks/series-line";
import type { Paint, SceneNode } from "../scene/types";
import { fitText } from "../text/measure";
import { INK, ownPaint, signPaint, TEXT } from "../theme";
import { type Change, changeParts, type Stat } from "./stat-data";
import { BIG, type StatLayout, TOPS } from "./stat-layout";

// A stat's marks: its title, its number and its change from the top, and its course under
// them. The title is set as a chart's subtitle is, small and grey, and not with `headerNodes`:
// in a stat the number is the headline, and its title is the label over it.

/** What a stat's marks are drawn with: the stat, where its parts go, and the chart's own colour, its course's. */
export type StatAt = { stat: Stat; layout: StatLayout; own: Paint; env: Env };

/**
 * The colour of a change, by the way it is written as having gone: good or bad by the measure,
 * grey when it reads as none. When the measure says neither way is better it is ink, not the
 * chart's colour: the change is words under the number, and words are ink.
 */
const changeColor = (change: Change, stat: Stat): Paint =>
	signPaint(change.sign, stat.measure, INK);

/** The course's colour: the series' own when it brings one (Other's grey when it is that), else the chart's. A series' slot is not read. */
export const colorOf = (series: Series, at: Pick<StatAt, "own">): Paint =>
	ownPaint(series) ?? at.own;

/**
 * The change under the number: its arrow and how far in its colour, then what it is against,
 * when the layout gave that room too.
 */
function changeNode(change: Change, at: StatAt): SceneNode {
	const parts = changeParts(change, wordsOf(at.env).versus);
	const tail = at.layout.change === "all" ? parts.tail : "";
	return {
		kind: "text",
		part: "change",
		x: 0,
		y: TOPS.change,
		text: `${parts.head}${tail}`,
		runs: [
			{ text: parts.head, fill: changeColor(change, at.stat), weight: TEXT.value.weight },
			...(tail === "" ? [] : [{ text: tail, fill: TEXT.tick.fill }]),
		],
		...TEXT.name,
		baseline: "hanging",
	};
}

/** The title, the number and its change, from the top: each only when the layout gave it room. */
export function headNodes(at: StatAt): SceneNode[] {
	const { stat, layout, env } = at;
	const title: SceneNode = {
		kind: "text",
		part: "header",
		x: 0,
		y: TOPS.title,
		text: fitText(stat.title, env.width, TEXT.subtitle, env.measure),
		...TEXT.subtitle,
		baseline: "hanging",
	};
	const number: SceneNode[] =
		layout.number === undefined
			? []
			: [
					{
						kind: "text",
						part: "value",
						x: 0,
						y: TOPS.number,
						text: layout.number.text,
						...BIG,
						size: layout.number.size,
						baseline: "hanging",
					},
				];
	return [
		...(layout.title ? [title] : []),
		...number,
		...(layout.change !== "none" && stat.change !== undefined ? [changeNode(stat.change, at)] : []),
	];
}

/** The course drawn: its line, a wash under it, and the dot at its end. */
export function courseNodes(at: StatAt, table: TimeTable): SceneNode[] {
	const { course, plot } = at.layout;
	if (course === undefined) return [];
	const where = { buckets: table.x.buckets, center: course.center, place: course.place };
	return seriesLine(course.series, where, {
		color: colorOf(course.series, at),
		curve: "straight",
		washTo: plot.y + plot.height,
	});
}
