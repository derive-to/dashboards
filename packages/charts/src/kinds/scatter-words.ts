import { writerIn } from "../data/format";
import type { Env, Measure } from "../data/types";
import { type AllWords, linkByGroup, wordsOf } from "../data/words";
import { counted, FEW, firstFew, hollowSaid, noValue, shownOf, summary } from "../describe";
import { lazyStop } from "../scene/lazy";
import type { HoverStop } from "../scene/types";
import { type CornerCounts, isEvery, type Placed, type PointSet } from "./scatter-data";
import {
	carried,
	correlation,
	type Fitted,
	groupAgainst,
	LEAST,
	rText,
	type ScatterFit,
} from "./scatter-fit";
import { clearOf, ringOf, type ScatterDot } from "./scatter-layout";
import { colorOf, type ScatterAt } from "./scatter-marks";

// A scatter in words: which two measures, how many points it was given, how many had no value
// (no place) and, in a sized chart, which were drawn hollow for a size they lack or have below
// zero; how the measures move together, said only when the number of points carries it, and
// that they show no clear link when it does not; how many points each named corner holds; what
// is written under the chart of its fits; and what a pointer finds at a dot.

/** How a count is written in a summary's own sentence: the sentences are English, so its grouping is too. */
const COUNT = writerIn("en-US");

function relationship(x: string, y: string, direction: "up" | "down" | "none", count: number) {
	if (direction === "none")
		return `No clear link between ${x} and ${y} in these ${counted(count, "point")}`;
	return direction === "up" ? `${y} tends to rise with ${x}` : `${y} tends to fall as ${x} rises`;
}

/**
 * How the two measures move together, said of two points or more: "Revenue tends to rise with
 * Seats" when that many points carry a link of that strength (`carried`), else that these
 * points show no clear link. Never by a fixed strength: eight points with no link at all pass
 * one two times in three. Where a group's own points carry a link against it, that the link
 * differs by group: the pooled one would be said against the lines drawn for each group.
 */
export function linkSaid(
	points: readonly Placed[],
	at: { x: Measure; y: Measure; env: Env },
): string | undefined {
	const count = points.length;
	if (count < 2) return undefined;
	const r = correlation(points);
	const words = wordsOf(at.env).scatter;
	const say = words.relationship ?? relationship;
	if (!carried(r, count)) return say(at.x.label, at.y.label, "none", count);
	if (groupAgainst(points, r)) return (words.linkByGroup ?? linkByGroup)(at.x.label, at.y.label);
	return say(at.x.label, at.y.label, r > 0 ? "up" : "down", count);
}

/**
 * What a scatter's words are written with: its two measures, and the measure its dots' sizes
 * show, when they show one.
 */
export type Wording = { x: Measure; y: Measure; size?: Measure | undefined };

/**
 * What a scatter's summary speaks of: the points the chart cleaned (not the points given
 * again), how many it was given, how many groups its colours tell apart, how many points each
 * named corner holds (where two levels part the plot in four), and its panels, all of them and
 * those drawn, where each group has its own.
 */
export type Plotted = {
	points: readonly Placed[];
	given: number;
	groups: number;
	corners?: CornerCounts | undefined;
	panels?: { all: number; shown: number } | undefined;
};

/**
 * The points a sized scatter draws hollow: those with no size, counted, and those whose size is
 * below zero, each by name with its size (`hollowSaid`). None when it draws no size.
 */
function hollowOf(points: readonly Placed[], size: Measure | undefined) {
	if (size === undefined) return [];
	const below = points.flatMap((p) =>
		p.size !== undefined && p.size < 0 ? [`${p.label}, ${size.text(p.size)}`] : [],
	);
	const none = points.filter((p) => p.size === undefined).length;
	return hollowSaid({ none, below }, size.label);
}

/**
 * How many points each named corner holds, in reading order ("9 of 32 are in Large and dear, 8
 * in Small and dear"), and how many lie on one of the two lines, which are in no corner: said
 * apart, so the corners' counts and it add up to the points drawn.
 */
function cornersSaid(counts: CornerCounts | undefined): (string | undefined)[] {
	if (counts === undefined) return [];
	const clauses = counts.named.map(({ name, count }, i) => {
		const are = count === 1 ? "is" : "are";
		const said = COUNT.text(count);
		return i === 0
			? `${said} of ${COUNT.text(counts.all)} ${are} in ${name}`
			: `${said} in ${name}`;
	});
	return [
		firstFew(clauses, (clause) => clause, { most: clauses.length }),
		counts.onLine > 0 ? `On a line, in no corner: ${counted(counts.onLine, "point")}` : undefined,
	];
}

/**
 * What a scatter shows: how many points it was given; when dots are drawn (`shown` of them),
 * how many groups their colours tell apart (said of two or more, as a legend names them), or
 * how many panels they are drawn in, and the measure their sizes show; how the measures move
 * together, how many points each named corner holds, the points that had no place because a
 * value was missing, and in a sized chart the points drawn hollow. Of panels it names no
 * strongest or weakest: the highest r is most often the smallest panel's, by chance.
 */
export function describeScatter(
	data: Plotted,
	at: Wording & { shown: number; env: Env },
	link = linkSaid(data.points, at),
): string {
	const { points, given, groups, panels } = data;
	const drawn = at.shown > 0;
	const sized = drawn ? at.size : undefined;
	return summary(
		[
			`Scatter of ${at.y.label} against ${at.x.label}`,
			counted(given, "point"),
			drawn && groups > 1 ? counted(groups, "group") : undefined,
			panels === undefined ? undefined : `in ${shownOf(panels.all, panels.shown, "panel")}`,
			sized === undefined ? undefined : `sized by ${sized.label}`,
		],
		[
			link,
			...cornersSaid(data.corners),
			noValue(given - points.length, "point"),
			...hollowOf(points, sized),
		],
	);
}

/** What a set of points is called under the chart: its group's name, or the words for those in none. */
const setName = (set: PointSet, words: AllWords) => set.group ?? words.scatter.ungrouped;

/** What a chart's fits are said with: which kind was asked, the x measure, and whether each fit's r is already written over its panel. */
type FitWording = {
	kind: ScatterFit;
	x: Measure;
	y: Measure;
	link: string | undefined;
	env: Env;
	overPanels?: boolean;
};

/**
 * What was fitted: a fit through every point with its count (and its r, for a line); else the
 * groups fitted, each with its line's r, unless each panel says its own over it.
 */
function fittedSaid(fits: readonly Fitted[], at: FitWording): string | undefined {
	const { kind } = at;
	const words = wordsOf(at.env);
	const drawn = fits.filter((fit) => fit.path !== undefined);
	const [only] = drawn;
	if (only === undefined) return undefined;
	if (isEvery(only.set))
		return kind === "line"
			? words.scatter.line(only.count, rText(only.r))
			: words.scatter.smooth(only.count);
	if (at.overPanels === true) return words.scatter.panelFits(kind);
	const named = drawn.map((fit) => words.scatter.fitted(setName(fit.set, words), rText(fit.r)));
	return words.scatter.fits(kind, named);
}

/** A group's own trend beside its name and point count. */
function groupDirection(x: string, y: string, direction: "up" | "down" | "none", count: number) {
	if (direction === "none") return relationship(x, y, direction, count);
	return direction === "up"
		? `${y} generally rises with ${x}`
		: `${y} generally falls as ${x} rises`;
}

/** Plain words describe the fitted groups themselves, whose directions can disagree. */
function fitRelationship(fits: readonly Fitted[], at: FitWording) {
	const drawn = fits.filter((fit) => fit.path !== undefined);
	if (drawn.length === 0) return;
	if (at.kind !== "line" || drawn.every((fit) => isEvery(fit.set))) return at.link;
	const words = wordsOf(at.env);
	const sections = drawn.slice(0, FEW).map((fit) => {
		const { r, count } = fit;
		const direction = carried(r, count) ? (r > 0 ? "up" : "down") : "none";
		const x = at.x.label;
		const y = at.y.label;
		const trend =
			words.scatter.relationship?.(x, y, direction, count) ??
			groupDirection(x, y, direction, count);
		return `${setName(fit.set, words)} (${words.scatter.panel(count)}) · ${trend}`;
	});
	if (drawn.length > sections.length) sections.push(words.more(drawn.length - sections.length));
	const count = fits.reduce((sum, fit) => sum + fit.count, 0);
	return [words.scatter.panel(count), ...sections].join(". ");
}

/** Why some sets have no fit, for one reason: every point's, or the groups', the first few by name. */
function noFitSaid(
	fits: readonly Fitted[],
	why: "few" | "flat",
	at: FitWording,
): string | undefined {
	const words = wordsOf(at.env);
	const none = fits.filter((fit) => fit.why === why);
	if (none.length === 0) return undefined;
	const names = none.flatMap((fit) => (isEvery(fit.set) ? [] : [setName(fit.set, words)]));
	return words.scatter.noFit({
		kind: at.kind,
		why,
		least: LEAST[at.kind],
		x: at.x.label,
		named: names.slice(0, FEW),
		more: Math.max(0, names.length - FEW),
	});
}

/**
 * What is written under a chart of its fits: what was fitted ("Line fitted to 214 points (r =
 * −0.62)", with no r for a smooth fit, which has none), and why any set of points has no fit.
 * Nothing for a chart that asks for no fit.
 */
export function fitNote(
	fits: readonly Fitted[],
	at: Omit<FitWording, "kind"> & { kind: ScatterFit | undefined },
): string | undefined {
	const { kind } = at;
	if (kind === undefined) return undefined;
	const how = { ...at, kind };
	const said = [fittedSaid(fits, how), noFitSaid(fits, "few", how), noFitSaid(fits, "flat", how)];
	const parts = said.filter((part) => part !== undefined);
	const details = parts.join(" · ");
	if (!details) return;
	const trend = fitRelationship(fits, how);
	return trend === undefined ? details : `${trend}. ${details}`;
}

/** What a dot's stop is written with, besides its marks' colours: the measures, whether points are drawn as pictures, and what is said beside its name. */
type StopAt = ScatterAt &
	Wording & {
		/** Whether the chart draws points as their pictures. */
		pictured?: boolean;
		/** Said beside the dot's name: the panel it is in. */
		note?: string;
	};

/**
 * What makes a pointer on a mark find it, in a chart that draws pictures: a picture's ring
 * holds a pointer anywhere on the picture, and lights in place of a dot drawn over it; a plain
 * dot is found on its own disc, so one lying over a picture can still be reached. A chart of
 * dots alone needs neither: the nearest dot is the one found.
 */
function heldBy(dot: ScatterDot, pictured: boolean | undefined): Pick<HoverStop, "outline" | "r"> {
	if (pictured !== true) return {};
	return dot.image === undefined ? { r: clearOf(dot).r } : { outline: ringOf(dot) };
}

/**
 * What a pointer finds at a dot: its name, its two values, and its size when it has one, one
 * below zero said so. Each item carries the dot's radius, so the lit ring goes round the whole
 * of a large dot.
 */
export function stopOf(dot: ScatterDot, at: StopAt): HoverStop {
	const color = colorOf(dot.point, at);
	const item = (key: string, measure: Measure, value: number) => ({
		key,
		label: measure.label,
		value: measure.text(value),
		color,
		x: dot.x,
		y: dot.y,
		r: dot.r,
	});
	const { size } = dot.point;
	const stop = {
		key: dot.key,
		x: dot.x,
		y: dot.y,
		title: dot.point.label,
		...(at.note === undefined ? {} : { note: at.note }),
		...heldBy(dot, at.pictured),
	};
	// A dot's values are written when its stop is first read: piling 20,000 dots writes none.
	return lazyStop(stop, () => [
		item("x", at.x, dot.point.x),
		item("y", at.y, dot.point.y),
		...(at.size === undefined || size === undefined
			? []
			: [
					{
						...item("size", at.size, size),
						...(size < 0 ? { aside: wordsOf(at.env).belowZero } : {}),
					},
				]),
	]);
}
