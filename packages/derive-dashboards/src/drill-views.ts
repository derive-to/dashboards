import {
	BREAKDOWN_FIRST,
	type DrillField,
	type DrillGroupedView,
	type DrillSummary,
	type DrillView,
	type Grain,
	isMark,
	MICROS_PER_DAY,
	parseTextTime,
	resolveDimension,
	type WireQuery,
} from "@derive-to/dashboards-core";
import { EngineError } from "@derive-to/dashboards-core/engine";
import {
	breakdownQuery,
	type LineSemantics,
	MAX_KEPT_GROUPS,
	population,
	trendQuery,
} from "@derive-to/dashboards-core/internal";
import { clockOf, drillRead } from "./drill-access";
import { otherChange } from "./drill-change";
import { sealedView } from "./drill-group-seal";
import type { Opened } from "./drill-open";
import { numberOf } from "./drill-totals";

export { compareGroups } from "./drill-comparison";

/** A group of this many rows or fewer opens on its items. */
const SMALL_GROUP = 20;

/** How many fields a first Breakdown tries past those with one value at this step. */
const FIRST_TRIES = 3;

const unsupported = (reason: string): never => {
	throw new EngineError("DRILL_UNSUPPORTED", reason);
};

/** What decides the view a drill opens on: what it can show, how many rows, the fields offered. */
export type MetricView = Exclude<DrillView, { by: "comparison" }>;
type Choice = Pick<DrillSummary, "can" | "itemCount" | "offered">;

/**
 * The view a drill opens on when it names none (Breakdown with no field), Rules, section 5:
 * a formula's Explanation, else Items for a small group, else Breakdown by the first offered field (`first` lets a Breakdown
 * that finds one value try the next), else Over time, else Items.
 */
function firstView(summary: Choice): MetricView & { first?: true } {
	// A formula opens on what it is made of.
	if (summary.can.explanation.ok) return { by: "explanation" };
	const count = summary.itemCount === undefined ? undefined : numberOf(summary.itemCount);
	if (summary.can.items.ok && count !== undefined && count <= SMALL_GROUP) return { by: "items" };
	const [field] = summary.offered;
	if (field !== undefined) return { by: "breakdown", member: field.id, first: true };
	if (summary.can.trend.ok) return { by: "trend" };
	return summary.can.explanation.ok ? { by: "explanation" } : { by: "items" };
}

/**
 * The view a drill shows, normalized: Breakdown with no field picks the first view by the rules;
 * a view the drill cannot show is refused with its reason.
 */
export function chosenView(view: MetricView, summary: Choice): MetricView & { first?: true } {
	const chosen = view.by === "breakdown" && view.member === undefined ? firstView(summary) : view;
	const can = summary.can[chosen.by];
	if (!can.ok) unsupported(can.reason);
	if (chosen.by === "breakdown" && !summary.offered.some((f) => f.id === chosen.member))
		unsupported(`"${chosen.member ?? ""}" is not a field this drill can be broken down by.`);
	return chosen;
}

/** The grains Over time may draw a span at: those that give between 2 and 400 points. */
function grainsFor(range: { from: string; to: string } | undefined): Grain[] {
	if (range === undefined) return ["month", "quarter"];
	const from = parseTextTime(range.from);
	const to = parseTextTime(range.to);
	if (from === undefined || to === undefined) return ["month", "quarter"];
	const days = Number(to - from) / Number(MICROS_PER_DAY);
	const sizes: [Grain, number][] = [
		["minute", 1 / 1440],
		["hour", 1 / 24],
		["day", 1],
		["week", 7],
		["month", 30],
		["quarter", 91],
		["year", 365],
	];
	return sizes.filter(([, d]) => days / d >= 2 && days / d <= 400).map(([g]) => g);
}

/** Over time: the line's population by its time field, at a grain that fits, its range and grains. */
async function trendView(
	o: Opened,
	rows: WireQuery,
	view: Extract<DrillView, { by: "trend" }>,
	offered: DrillField[],
): Promise<DrillGroupedView> {
	const query = trendQuery(o.x.rt.options.model, rows, clockOf(o.x), view.grain);
	const time = query.time;
	const answer = await drillRead(o, query, time === undefined ? [] : [time.dimension]);
	const range = answer.receipt.range;
	return {
		by: "trend",
		answer,
		drill: await sealedView(o, answer, {}),
		offered,
		...(time?.grain === undefined ? {} : { grain: time.grain }),
		...(range === undefined ? {} : { range }),
		grains: grainsFor(range),
		throughNow: time !== undefined && "last" in time.range && time.range.includeCurrent,
	};
}

/** A Breakdown or Over time of the line's population, its answer sealed once for its clicks. */
export async function groupedView(
	o: Opened,
	ask: {
		set: WireQuery;
		line: LineSemantics;
		view: Extract<DrillView, { by: "breakdown" | "trend" }> & { first?: true };
		offered: DrillField[];
	},
): Promise<{ shown: DrillGroupedView; view: DrillView }> {
	const rows = population(o.x.rt.options.model, ask.set, o.drill);
	const { view } = ask;
	if (view.by === "trend") return { shown: await trendView(o, rows, view, ask.offered), view };
	const fields =
		view.first === true ? ask.offered.map((f) => f.id).slice(0, FIRST_TRIES) : [view.member ?? ""];
	return firstTelling(o, { line: ask.line, offered: ask.offered, view, rows }, fields);
}

/**
 * The first of the fields whose Breakdown tells something: more than one group (one group is
 * the step itself again). Tried one after another, since each is a read; the last is kept anyway.
 */
async function firstTelling(
	o: Opened,
	ask: Omit<Parameters<typeof breakdownView>[1], "member">,
	fields: readonly string[],
): Promise<{ shown: DrillGroupedView; view: DrillView }> {
	const [member, ...rest] = fields;
	if (member === undefined) return unsupported("There is no field to break this down by.");
	const shown = await breakdownView(o, { ...ask, member });
	const groups = shown.answer.rows.filter((r) => !r.some((c) => isMark(c) && c.mark === "all"));
	// The view keeps its search: a client keeps each answer under the view it answers, and a
	// searched answer kept under the plain view would stand in for it once the search is cleared.
	if (groups.length !== 1 || shown.search !== undefined || shown.answer.status !== "complete")
		return {
			shown,
			view: {
				by: "breakdown",
				member,
				...(shown.search === undefined ? {} : { search: shown.search }),
			},
		};
	const offered = ask.offered.map((field) =>
		field.id === member ? { ...field, single: true as const } : field,
	);
	return rest.length === 0
		? { shown: { ...shown, offered }, view: { by: "breakdown", member } }
		: firstTelling(o, { ...ask, offered }, rest);
}

/** Whether a field's values are text a person can search: a string or a ref, never a number's bucket. */
function searchable(o: Opened, member: string): boolean {
	const def = resolveDimension(o.x.rt.options.model, o.x.query.source, member)?.dimension;
	return (
		def?.kind === "string" || def?.kind === "ref" || (def?.kind === "expr" && def.type === "string")
	);
}

/**
 * Whether a Breakdown has more groups than it draws at first: more read, an Other row, or some
 * left out by a provider that has no Other.
 */
const holdsMore = ({ rows, status }: DrillGroupedView["answer"]) =>
	rows.length > BREAKDOWN_FIRST ||
	status === "truncated" ||
	rows.some((r) => r.some((c) => isMark(c) && c.mark === "other"));

/**
 * A Breakdown: the top groups of a field, then Other, ranked by the line when it adds up, else
 * by their rows; of the change against the tile's comparison when it has one (Other with its own
 * change); narrowed by a search in a text field with more values than it draws.
 */
async function breakdownView(
	o: Opened,
	ask: {
		rows: WireQuery;
		line: LineSemantics;
		view: Extract<DrillView, { by: "breakdown" }>;
		offered: DrillField[];
		member: string;
	},
): Promise<DrillGroupedView> {
	const { member } = ask;
	const { answer, drill, text, rankedBy, compared } = await sealedBreakdown(o, ask);
	const more = holdsMore(answer);
	return {
		by: "breakdown",
		answer,
		drill,
		offered: ask.offered,
		member,
		...(compared ? { change: true as const } : {}),
		...((more || text !== undefined) && searchable(o, member) ? { searchable: true as const } : {}),
		...(text === undefined ? {} : { search: text }),
		...(rankedBy === undefined || compared ? {} : { rankedBy }),
	};
}

/**
 * A Breakdown's read, sealed for its clicks. Groups with long names (page addresses) can be too
 * many for their Other to open: then only as many as it draws at first are read.
 */
async function sealedBreakdown(
	o: Opened,
	ask: Parameters<typeof breakdownView>[1],
	groups = MAX_KEPT_GROUPS,
): Promise<Awaited<ReturnType<typeof readBreakdown>> & { drill: DrillGroupedView["drill"] }> {
	const read = await readBreakdown(o, ask, groups);
	const drill = await sealedView(o, read.answer, {
		limited: true,
		...(read.text === undefined ? {} : { search: { member: ask.member, text: read.text } }),
	});
	const tooLong = drill.closed?.some((row) => row.code === "OTHER_TOO_LARGE") === true;
	return tooLong && groups > BREAKDOWN_FIRST
		? sealedBreakdown(o, ask, BREAKDOWN_FIRST)
		: { ...read, drill };
}

/** A Breakdown's read: the query for its field (searched, ranked, against the comparison) and its answer. */
async function readBreakdown(o: Opened, ask: Parameters<typeof breakdownView>[1], groups: number) {
	const { view, member, line } = ask;
	const compare = o.x.query.time?.compare;
	const asked = view.member === member ? view.search : undefined;
	const text = asked === "" ? undefined : asked;
	const query = breakdownQuery(ask.rows, member, o.drill, {
		...(compare === undefined ? {} : { compare }),
		...(text === undefined ? {} : { search: text }),
		rankByRows: !line.additive,
		groups,
	});
	const read = await drillRead(o, compare === undefined ? query : { ...query, total: true }, [
		member,
	]);
	return {
		answer: compare === undefined ? read : otherChange(read),
		text,
		rankedBy: line.additive ? undefined : query.measures.at(-1)?.id,
		compared: compare !== undefined,
	};
}
