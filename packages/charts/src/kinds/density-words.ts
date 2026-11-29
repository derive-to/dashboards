import { countReads } from "../data/bands";
import { type Percent, writerIn } from "../data/format";
import { least } from "../data/range";
import type { Measure } from "../data/types";
import { type AllWords, ENGLISH } from "../data/words";
import { counted, FEW, firstFew, noValue, summary } from "../describe";
import type { HoverStop } from "../scene/types";
import { type Counted, FEWEST, type Read, type Spread, shareOf } from "./density-data";
import { middleOf, runOf } from "./density-layout";
import { bandKey, colorOf, type DensityAt } from "./density-marks";

// What a density chart says: what a pointer finds on a band, and the summary. A band's stop
// gives each group's share of its own values there and how many values that is, the very
// numbers its curve is drawn through. The summary names the groups with their counts, says
// each one's median, which have too few values for a curve, when most of the values fall in one
// band (the chart then shows no shape), and how many points had no value.

/**
 * A stop for each band, when some group has a curve: titled and keyed by its two edges, with
 * each curved group's share there, how many of its values that is, and where its curve stands.
 * A group with no curve has no place on the picture to point at, and its shares are not said.
 */
export function stopsOf(at: DensityAt): HoverStop[] {
	const { layout, env, words } = at;
	const { plot, spread } = layout;
	const curved = spread.groups.filter((group) => group.curved);
	if (curved.length === 0) return [];
	const count = countReads(env);
	const text = at.measure.text;
	return spread.bands.map((band, i) => {
		const { left, right } = runOf(band, layout);
		const x = middleOf(band, layout);
		const items = curved.map((group) => ({
			key: group.key,
			label: at.grouped ? group.label : at.measure.label,
			value: at.percent(shareOf(group, i)),
			aside: words.density.of(count.text(group.counts[i] ?? 0), count.text(group.values.length)),
			color: colorOf(group, at),
			x,
			y: layout.y(shareOf(group, i)),
		}));
		return {
			key: bandKey(band),
			x,
			y: Math.min(...items.map((item) => item.y)),
			title: words.histogram.range(text(band.from), text(band.to)),
			band: { x: left, y: plot.y, width: right - left, height: plot.height },
			items,
		};
	});
}

/** How a count is written in a summary: its sentences are English, so its grouping is too. */
const COUNT = writerIn("en-US");

/** A group by name with how many values it has: "Won (412)". */
const withCount = (group: Counted) => `${group.label} (${COUNT.text(group.values.length)})`;

/**
 * Some things said one after another: "A and B", "A, B and C", and past a few, the first few
 * and how many more. Things that hold commas of their own are parted by semicolons.
 */
function listed(things: readonly string[]): string {
	const last = things.at(-1);
	if (last === undefined || things.length > FEW) return firstFew(things, (one) => one);
	const parted = things.some((one) => one.includes(",")) ? "; " : ", ";
	return things.length === 1 ? last : `${things.slice(0, -1).join(parted)} and ${last}`;
}

/**
 * Where the values lie: each group's median, by name; the one median of points in no group; or,
 * when they all read as one value, that value alone, with no median from it to itself.
 */
function middles(data: Spreaded, text: (value: number) => string): string {
	const { read, spread } = data;
	if (spread.point)
		return `${read.all.length === 1 ? "Value" : "All values"}: ${text(least(read.all))}`;
	const valued = spread.groups.flatMap((group) =>
		group.median === undefined ? [] : [{ label: group.label, median: text(group.median) }],
	);
	const said = read.grouped
		? firstFew(valued, (one) => `${one.label} ${one.median}`)
		: (valued[0]?.median ?? "");
	return `Median: ${said}`;
}

/**
 * The groups with too few values for a curve, each with its count, as the line under the plot
 * names them; nothing for none, or when no curve is drawn of any value.
 */
function fewSaid(data: Spreaded): string | undefined {
	const { read, spread } = data;
	const few = spread.groups.filter((group) => group.values.length < FEWEST);
	if (few.length === 0 || spread.point) return undefined;
	const named = read.grouped
		? firstFew(few, (group) => withCount(group))
		: counted(read.all.length, "point");
	return `Too few for a curve: ${named}`;
}

/**
 * That nine tenths of the values or more fall in one band, in some words: their share and the
 * band's two edges. Nothing when they do not, or when no curve is drawn to be read as a shape.
 */
function crowdSaid(
	spread: Spread,
	at: Wording & { shown: number; words: Pick<AllWords, "density" | "histogram"> },
): string | undefined {
	const { crowd } = spread;
	if (crowd === undefined || at.shown === 0) return undefined;
	const text = at.measure.text;
	const band = at.words.histogram.range(text(crowd.band.from), text(crowd.band.to));
	return at.words.density.crowded(at.percent(crowd.share), band);
}

/**
 * What the chart says beside its picture, in the host's words: that most of the values fall in
 * one band, when they do. The picture is then a spike and a flat line, and says so itself.
 */
export const footnoteOf = (at: DensityAt, shown: number): string | undefined =>
	crowdSaid(at.layout.spread, { ...at, shown });

/** What a density chart's words are written with: its measure, and its one percent writer. */
export type Wording = { measure: Measure; percent: Percent };

/** What a density chart's summary speaks of: its points as read, and the bands they are cut into. */
export type Spreaded = { read: Read; spread: Spread };

/**
 * What the chart shows, in words: its measure and its groups with their counts (or how many
 * points, when they are in no group), in how many bands it drew them (`shown`, none when it
 * drew no curve), each group's median, which groups have too few values for a curve, whether
 * nine tenths of the values fall in one band, and how many points had no value.
 */
export function describeDensity(data: Spreaded, at: Wording & { shown: number }): string {
	const { read, spread } = data;
	const { measure } = at;
	const text = measure.text;
	const what = `Density chart of ${measure.label}`;
	const opening = [
		read.grouped ? `${what} for ${listed(spread.groups.map((group) => withCount(group)))}` : what,
		read.grouped ? undefined : counted(read.given, "point"),
		at.shown > 0 ? counted(at.shown, "band") : undefined,
	];
	const missing = noValue(read.given - read.all.length, "point");
	if (read.all.length === 0) return summary(opening, [missing]);
	return summary(opening, [
		middles(data, text),
		fewSaid(data),
		crowdSaid(spread, { ...at, words: ENGLISH }),
		missing,
	]);
}
