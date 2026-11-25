import { checkInput, keysOf } from "../data/clean";
import { type Points, percentText } from "../data/format";
import type { Env, Measure, TimeTable, ValueIn } from "../data/types";
import type { Scene } from "../scene/types";
import { seriesPaint } from "../theme";
import { settled, statOf } from "./stat-data";
import { layoutOf } from "./stat-layout";
import { courseNodes, headNodes } from "./stat-marks";
import { describeStat, stopsOf } from "./stat-words";

// One number, what it is read against, and its course: what sits at the top of a dashboard. The
// change is green or red by what is good for the measure (a fall in churn is green), and is
// said with an arrow as well, so colour is never the only sign. Its title is set small over the
// number, not as a chart's header is: here the number is the headline. A stat is never bare:
// in too small a picture it gives up its change, then its number, and keeps its title.

export type StatOptions = {
	title: string;
	measure: Measure;
	/** The number the stat is about. */
	value: ValueIn;
	/** The number as the host writes it, when it has a more exact way than the measure's. */
	text?: string;
	/**
	 * What it is read against, and the name of that: "last month". The name stands for the
	 * value (a stat says "vs last month"; its value is said only when it has no name), where
	 * ranked bars, which have room in a tooltip, say both.
	 */
	against?: ValueIn;
	againstLabel?: string;
	/**
	 * How a change is written when the values are shares: "4 pts" for a size of 4, with no sign
	 * (the stat's arrow says which way). Without it a share's change is said by its arrow and
	 * what it is against, never as a percent of a percent.
	 */
	points?: Points;
	/** The palette place of the course's colour. */
	slot?: number;
};

/** The keys statChart takes: any other is refused, with the one it most likely meant. */
const KEYS = keysOf<StatOptions>({
	title: true,
	measure: true,
	value: true,
	text: true,
	against: true,
	againstLabel: true,
	points: true,
	slot: true,
});

/** A stat: a number, its change, and (given a series) its course underneath. */
export function statChart(
	given: TimeTable<ValueIn> | undefined,
	options: StatOptions,
	env: Env,
): Scene {
	const checked = checkInput({ what: "course", data: given }, options, env, {
		known: KEYS,
		needs: ["measure", "title"],
	});
	const stat = statOf(options, percentText(env.locale));
	const table = settled(checked);
	const layout = layoutOf(stat, table, env);
	const at = { stat, layout, own: seriesPaint(options.slot ?? 0), env };
	const stops = table === undefined ? [] : stopsOf(at, table);
	return {
		width: env.width,
		height: env.height,
		plot: layout.plot,
		summary: describeStat(stat, { table, env }),
		nodes: [...headNodes(at), ...(table === undefined ? [] : courseNodes(at, table))],
		...(stops.length === 0 ? {} : { hover: { snap: "x" as const, stops } }),
	};
}
