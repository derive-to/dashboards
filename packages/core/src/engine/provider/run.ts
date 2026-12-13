import { EngineError } from "../../error/refusal";
import type { Model } from "../../model/types";
import { otherFilter } from "../../query/drill/compose";
import type { WireFilter } from "../../query/filter";
import { answersWhole, withoutGrain } from "../../query/fold";
import {
	hasSegments,
	type Kept,
	keptQuery,
	limitedDimensions,
	rankQuery,
	segmentCuts,
	segmentOtherQuery,
	uncutQuery,
	withSegmentOthers,
} from "../../query/segments";
import type { Cell, WireQuery } from "../../query/types";
import { readsPrevious, readsTotal } from "../../result/calc";
import { comparisonQuery } from "../../time/compare";
import { formatTextTime } from "../../time/instant";
import type { Span } from "../../time/range";
import { canonical } from "../../value/canonical";
import { planAccess } from "../access";
import { check, spanOf } from "../checks";
import { readable } from "../context";
import { tenantOf } from "../custom/ask";
import type { HostRows, ReadContext } from "../custom/request";
import { queryMeasures } from "../measure";
import type { Answer, EngineInput, Ran } from "../types";
import { answerOf, keysOf, rankAnswer } from "./answer";
import { type Read, readAnswer } from "./decode";
import type {
	ProviderAnswer,
	ProviderLevels,
	ProviderRead,
	ProviderWants,
	QueryProvider,
} from "./request";

/**
 * The query shapes a provider is not asked yet (a known gap): a dimension's own top values
 * ranked by a calculation, and the top groups of a calculation over time. A dimension's own
 * limit without Other is the provider's to apply, as the query's limit is: it keeps the
 * dimension's top values by its ranking, each with all its rows. A dimension's own Other is
 * the library's (`provideSegmented`).
 */
function refuseUnsupported(query: WireQuery): void {
	const calcs = calcIds(query);
	if ((query.dimensions ?? []).some((d) => d.rankBy !== undefined && calcs.has(d.rankBy.by)))
		throw new EngineError(
			"PROVIDER_UNSUPPORTED",
			`"${query.source}" is answered by a provider, which does not rank a dimension's own top values by a calculation yet.`,
		);
	if (ranksByCalc(query) && query.limit !== undefined && query.time?.grain !== undefined)
		throw new EngineError(
			"PROVIDER_UNSUPPORTED",
			`"${query.source}" is answered by a provider, which does not keep the top groups of a calculation over time yet.`,
		);
}

/** Which levels the answer must carry besides its rows, from the query alone. */
export function providerWants(query: WireQuery): ProviderWants {
	const reads = readsTotal(query);
	return {
		totals: query.total === true || reads,
		whole: reads && query.time?.grain !== undefined,
		other: query.other === true && query.limit !== undefined,
	};
}

/** A filter as the wire says it: without the engine's own `broad` mark, which a provider never reads. */
function plainFilter(filter: WireFilter): WireFilter {
	if ("all" in filter) return { all: filter.all.map(plainFilter) };
	if ("any" in filter) return { any: filter.any.map(plainFilter) };
	if ("not" in filter) return { not: plainFilter(filter.not) };
	if ("some" in filter) return { some: { ...filter.some, where: plainFilter(filter.some.where) } };
	if ("none" in filter) return { none: { ...filter.none, where: plainFilter(filter.none.where) } };
	if (!("broad" in filter)) return filter;
	const { broad: _broad, ...leaf } = filter;
	return leaf;
}

const rangeOf = (span: Span) => ({ from: formatTextTime(span.from), to: formatTextTime(span.to) });

/** The request a provider is sent for one engine input. */
function readOf(input: EngineInput, span: Span | undefined, compare?: ProviderRead["compare"]) {
	const { query } = input;
	const request: ProviderRead = {
		source: query.source,
		tenant: tenantOf({ input }),
		principal: input.principal,
		calendar: input.calendar,
		query: query.filters === undefined ? query : { ...query, filters: plainFilter(query.filters) },
		...(span === undefined ? {} : { range: rangeOf(span) }),
		...(compare === undefined ? {} : { compare }),
		lock: input.locks ?? [],
		required: input.required ?? [],
		wants: providerWants(query),
		maxRows: input.maxRows ?? Number.MAX_SAFE_INTEGER,
	};
	return request;
}

/**
 * Whether an error only says the read was stopped: the request went away (`signal`), or the
 * read ran past its deadline (core's own code `QUERY_TIMEOUT`, which the runtime's timeout
 * carries). A stop passes through as it is: no failure of the host's, and no reason to ask again.
 */
export function isStop(error: unknown, context: Pick<ReadContext, "signal">): boolean {
	if (context.signal.aborted) return true;
	return (
		typeof error === "object" && error !== null && "code" in error && error.code === "QUERY_TIMEOUT"
	);
}

/**
 * A provider's call, whose failure refuses this tile alone: a refusal it threw itself and a stop
 * (`isStop`) pass through, and any other error becomes `PROVIDER_FAILED`, with the host's error
 * as its cause.
 */
export async function failsAlone<T>(
	source: string,
	context: Pick<ReadContext, "signal">,
	run: () => Promise<T>,
): Promise<T> {
	try {
		return await run();
	} catch (error) {
		if (error instanceof EngineError || isStop(error, context)) throw error;
		throw new EngineError(
			"PROVIDER_FAILED",
			`The host's engine could not answer a query of "${source}".`,
			{ cause: error },
		);
	}
}

/** The levels the request asked for and the answer lacks, by name. */
function missing(request: ProviderRead, answered: ProviderAnswer) {
	const asked = [
		["totals", request.wants.totals, answered.totals],
		["whole", request.wants.whole, answered.whole],
		["other", request.wants.other, answered.other],
		["compare", request.compare !== undefined, answered.compare],
	] as const;
	return asked.filter(([, wanted, given]) => wanted && given === undefined).map(([name]) => name);
}

const answerInvalid = (message: string) => new EngineError("ANSWER_INVALID", message);

/**
 * A provider's answer to `request`, checked as the contract says and read: an object, every
 * level the request asked for, each row as wide as its layout and each cell as its measure
 * reads (`readAnswer`, with the model the request was made with). `ANSWER_INVALID` otherwise.
 */
/**
 * A provider's answer as the library reads it: checked, with only the levels the request asked
 * for (a level it did not ask for is not read).
 */
export function ownAnswer(model: Model, request: ProviderRead, given: unknown): ProviderAnswer {
	const own = ownLevels(request, answerShape(request, given));
	readAnswer(model, request.query, own);
	return own;
}

export function checkProviderAnswer(model: Model, request: ProviderRead, given: unknown): Read {
	const answer = answerShape(request, given);
	const levels = readAnswer(model, request.query, answer);
	const { limit } = request.query;
	if (answer.truncated === true && limit !== undefined && keysOf(levels.now.rows).length < limit)
		levels.now.other = [];
	return levels;
}

/** A provider's answer, checked as an object with every level the request asked for. */
function answerShape(request: ProviderRead, given: unknown): ProviderAnswer {
	const { source } = request.query;
	if (typeof given !== "object" || given === null)
		throw answerInvalid(`The provider's answer to a query of "${source}" is not an object.`);
	// A comparison is read, so checked, only when the request asked for one.
	const compare: unknown =
		request.compare !== undefined && "compare" in given ? given.compare : undefined;
	if (compare !== undefined && (typeof compare !== "object" || compare === null))
		throw answerInvalid(`The provider's comparison for a query of "${source}" is not an object.`);
	// Checked above as an object; its levels are each checked below, as the decoder reads them.
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion
	const answered = given as ProviderAnswer;
	const lacks = missing(request, answered);
	if (lacks.length > 0)
		throw answerInvalid(
			`The provider's answer to a query of "${source}" lacks ${lacks.join(", ")}, which the request asked for.`,
		);
	// Only the levels it asked for go on: a level it did not ask for is never read.
	return ownLevels(request, answered);
}

/**
 * The levels of an answer its request asked for, and no other: a level the request did not want
 * is not read (a provider that answers more gives the same answer as one that answers exactly,
 * so reads asked alone and asked as one agree). Rows are as given, checked when read.
 */
function ownLevels(request: ProviderRead, answered: ProviderAnswer): ProviderAnswer {
	const { wants } = request;
	const before = request.compare === undefined ? undefined : answered.compare;
	const levels = (given: Omit<ProviderLevels, "other">) => ({
		...(wants.totals && given.totals !== undefined ? { totals: given.totals } : {}),
		...(wants.whole && given.whole !== undefined ? { whole: given.whole } : {}),
	});
	return {
		rows: answered.rows,
		...levels(answered),
		...(wants.other && answered.other !== undefined ? { other: answered.other } : {}),
		...(before === undefined ? {} : { compare: { rows: before.rows, ...levels(before) } }),
		...(answered.truncated === true ? { truncated: true } : {}),
	};
}

/**
 * Answers a query through a host's provider: the host computes every level in its own engine,
 * in one call (more for a dimension's Other or a prior Other), and the library works out
 * the calcs, fills empty buckets and shapes the answer as the engine's. The request is checked as the engine checks it, and a viewer who can
 * read no row of the source is told so without the provider being asked.
 */
export async function provideQuery(
	input: EngineInput,
	provider: QueryProvider,
	context: ReadContext,
): Promise<Ran> {
	check(input);
	refuseUnsupported(input.query);
	const { query } = input;
	const priorCut =
		query.other === true &&
		provider.other !== false &&
		hasSegments(query) &&
		readsPrevious(query) &&
		!ranksByCalc(query);
	if (!priorCut && !keepsOwnOther(query)) return providePlain(input, provider, context);
	try {
		return await provideSegmented(input, provider, context);
	} catch (error) {
		// A provider that cannot read a cut's filters (a part of the calendar, say) answers the
		// field's every value: more than asked, never a value dropped unseen.
		if (!(error instanceof CutUnread) || priorCut) throw error;
		return providePlain({ ...input, query: everyValue(input.query) }, provider, context);
	}
}

/**
 * A request that carries a cut's filters (the kept values, or the rest) the provider could not
 * answer. A refusal of the engine's own, so `failsAlone` passes it through.
 */
class CutUnread extends EngineError {
	constructor(cause: unknown) {
		super("PROVIDER_UNSUPPORTED", "The provider could not read a group's cut.", { cause });
	}
}

/**
 * The provider as a cut asks it: each request asked once (the uncut totals are the same for the
 * kept values and the rest), and one that carries the cut's filters, which `uncut` does not,
 * refused or failed as `CutUnread`. One the viewer stopped stays as it was.
 */
function cutting(provider: QueryProvider, uncut: WireQuery): QueryProvider {
	const plain = JSON.stringify(uncut.filters === undefined ? null : plainFilter(uncut.filters));
	const asked = new Map<string, Promise<ProviderAnswer>>();
	const answer: QueryProvider["answer"] = async (request, at) => {
		try {
			return await provider.answer(request, at);
		} catch (error) {
			if (isStop(error, at) || JSON.stringify(request.query.filters ?? null) === plain) throw error;
			throw new CutUnread(error);
		}
	};
	return {
		...provider,
		answer: (request, at) => {
			const key = JSON.stringify(request);
			const known = asked.get(key);
			if (known !== undefined) return known;
			const made = answer(request, at);
			asked.set(key, made);
			return made;
		},
	};
}

/** Whether a dimension keeps its own Other: the values its limit leaves out, as one more row. */
const keepsOwnOther = (query: WireQuery) =>
	(query.dimensions ?? []).some((d) => d.limit !== undefined && d.other === true);

/** The query with no cut on the dimension that keeps Other: every value of it, each its own row. */
function everyValue(query: WireQuery): WireQuery {
	const dimensions = (query.dimensions ?? []).map((d) => {
		if (d.other !== true) return d;
		const { limit: _limit, other: _other, rankBy: _rankBy, ...every } = d;
		return every;
	});
	return { ...query, dimensions };
}

/**
 * A query with no dimension of its own Other: one request, and with the whole one more, the
 * query without its grain, as the engine reads it apart. With `totalsOf`, the totals and the
 * whole are that query's (`uncutQuery`), so a dimension's cut never changes a total. The whole
 * compares over the query's own comparison period, as the engine folds that period's rows: the
 * query without its grain would read another (the same length right before, not the buckets the
 * range spans moved back on the calendar, which differ where the range starts inside a bucket or
 * the clocks change).
 */
async function providePlain(
	input: EngineInput,
	provider: QueryProvider,
	context: ReadContext,
	totalsOf?: WireQuery,
): Promise<Ran> {
	const { query } = input;
	if (!answersWhole(query))
		return withCuts(query, await provideOnce(input, provider, context, { totalsOf }));
	const span = spanOf(input, query);
	const period = span && comparisonQuery(query, span, input.calendar);
	const [own, fold] = await Promise.all([
		provideOnce(input, provider, context, { totalsOf, period }),
		provideOnce({ ...input, query: withoutGrain(query) }, provider, context, {
			totalsOf: totalsOf && withoutGrain(totalsOf),
			period,
		}),
	]);
	return withCuts(query, { ...own, answer: withWholeOf(own.answer, fold.answer) });
}

/**
 * A dimension's own Other, as queries any provider answers (`query/segments`), so it is exact
 * for every measure, medians and distinct counts included, and asks nothing new of a provider
 * but its filters: each limited dimension ranked alone, the query kept to their top values, and
 * the values the one with Other left out as one more query without it. The totals read every
 * value, as the engine's do.
 */
async function provideSegmented(
	input: EngineInput,
	provider: QueryProvider,
	context: ReadContext,
): Promise<Ran> {
	const { query } = input;
	const indexes = limitedDimensions(query);
	const ranks = await Promise.all(
		indexes.map((i) => providePlain({ ...input, query: rankQuery(query, i) }, provider, context)),
	);
	const shut = ranks.find((r) => r.answer.unreadable === true);
	if (shut !== undefined) return shut;
	const kept: Kept = new Map(
		indexes.map((i, j) => [i, ranks[j]?.answer.rows.map((row) => row[0] ?? null) ?? []]),
	);
	const whole = uncutQuery(query);
	const other = segmentOtherQuery(query, kept);
	const cut = cutting(provider, whole);
	const [main, folded] = await Promise.all([
		providePlain({ ...input, query: keptQuery(query, kept) }, cut, context, whole),
		other && providePlain({ ...input, query: other }, cut, context, whole),
	]);
	const answer = withSegmentOthers(query, main.answer, folded?.answer);
	const short = ranks.some((r) => r.answer.truncated === true) ? { truncated: true as const } : {};
	return { ...main, answer: { ...answer, ...short }, cuts: segmentCuts(query, kept) };
}

/** The answer with the fold's rows, Other and totals as its whole, and the comparison's whole. */
function withWholeOf(answer: Answer, fold: Answer): Answer {
	if (answer.unreadable === true) return answer;
	const { rows, other, totals } = fold;
	const whole = {
		rows,
		...(other === undefined ? {} : { other }),
		...(totals === undefined ? {} : { totals }),
	};
	const cut = fold.truncated === true ? { truncated: true as const } : {};
	const then = fold.compare && {
		rows: fold.compare.rows,
		...(fold.compare.totals === undefined ? {} : { totals: fold.compare.totals }),
	};
	return {
		...answer,
		whole,
		...cut,
		...(answer.compare === undefined
			? {}
			: { compare: { ...answer.compare, ...(then === undefined ? {} : { whole: then }) } }),
	};
}

/** Each limited dimension's kept values, read off the rows the provider kept, as a drill's Other reads them. */
function withCuts(query: WireQuery, ran: Ran): Ran {
	const indexes = limitedDimensions(query);
	if (indexes.length === 0) return ran;
	const lead = query.time?.grain === undefined ? 0 : 1;
	const valuesAt = (i: number): Cell[] => {
		const seen = new Map<string, Cell>();
		for (const row of ran.answer.rows)
			seen.set(canonical([row[lead + i] ?? null]), row[lead + i] ?? null);
		return [...seen.values()];
	};
	const kept = new Map<number, readonly Cell[]>(indexes.map((i) => [i, valuesAt(i)]));
	return { ...ran, cuts: segmentCuts(query, kept) };
}

/**
 * A query with Other, for a provider that does not answer the query's own: the top groups
 * without it, one more read past an ungrained limit to tell whether a group was left out.
 */
function withoutOther(query: WireQuery): { query: WireQuery; limit?: number } {
	if (query.other !== true || query.limit === undefined) return { query };
	const { other: _other, ...rest } = query;
	if (query.time?.grain !== undefined) return { query: rest };
	return { query: { ...rest, limit: query.limit + 1 }, limit: query.limit };
}

const calcIds = (query: WireQuery) => new Set<string>((query.calc ?? []).map((c) => c.id));

/** Whether the query's order names a calculation (a Breakdown's size of change). */
const ranksByCalc = (query: WireQuery) => {
	const calcs = calcIds(query);
	return (query.order ?? []).some((entry) => calcs.has(entry.by));
};

/**
 * A query ranked by a calculation. A provider orders by what it reads, and the library works
 * out the calculations after it answers, so the provider is asked for every group, unordered,
 * and the library ranks them by the query's order and keeps its top ones. Other is not asked:
 * the groups left out are known only after the ranking, so the answer says it is cut.
 */
async function rankedByCalc(
	asked: EngineInput,
	provider: QueryProvider,
	context: ReadContext,
	around: Around,
): Promise<Ran> {
	const { order: _order, limit: _limit, other: _other, ...every } = asked.query;
	const ran = await provideAsked({ ...asked, query: every }, provider, context, around);
	return { ...ran, answer: rankAnswer(asked.query, ran.answer) };
}

/** One request to the provider, for a query with no whole to answer apart. */
async function provideOnce(
	asked: EngineInput,
	provider: QueryProvider,
	context: ReadContext,
	around: Around = {},
): Promise<Ran> {
	if (ranksByCalc(asked.query)) return rankedByCalc(asked, provider, context, around);
	if (provider.other !== false) return provideAsked(asked, provider, context, around);
	const { query, limit } = withoutOther(asked.query);
	const ran = await provideAsked({ ...asked, query }, provider, context, around);
	if (limit === undefined || ran.answer.rows.length <= limit) return ran;
	return {
		...ran,
		answer: { ...ran.answer, rows: ran.answer.rows.slice(0, limit), truncated: true },
	};
}

/** The query whose totals are another's: no groups, order or cut, with its totals asked. */
function totalsQuery(query: WireQuery): WireQuery {
	const { dimensions: _d, order: _o, limit: _l, other: _x, ...flat } = query;
	return { ...flat, total: true };
}

/** An answer with its totals and whole, now and in the comparison period, from `flat`'s. */
function withTotalsOf(own: ProviderAnswer, flat: ProviderAnswer, wants: ProviderWants) {
	const { totals: _totals, whole: _whole, compare, ...rows } = own;
	return {
		...rows,
		...levelsOf(flat, wants),
		...(compare === undefined
			? {}
			: { compare: { rows: compare.rows, ...levelsOf(flat.compare ?? {}, wants) } }),
	};
}

/** The totals and the whole a request wants, of a period's answer to `totalsQuery`. */
function levelsOf(flat: { totals?: HostRows; whole?: HostRows }, wants: ProviderWants) {
	return {
		...(wants.totals && flat.totals !== undefined ? { totals: flat.totals } : {}),
		...(wants.whole && flat.whole !== undefined ? { whole: flat.whole } : {}),
	};
}

/**
 * The provider's answer to `request`. With `flat` (`totalsQuery`), the totals and the whole are
 * that request's, asked at the same time: the rows of every group.
 */
async function answerTo(
	at: { provider: QueryProvider; context: ReadContext },
	request: ProviderRead,
	flat?: ProviderRead,
): Promise<ProviderAnswer> {
	// An answer that is not an object is refused before its levels are read.
	const ask = async (r: ProviderRead) => {
		const given: unknown = await failsAlone(request.source, at.context, () =>
			at.provider.answer(r, at.context),
		);
		// Its shape now; its cells are read once, as the request's whole answer.
		return answerShape(r, given);
	};
	const { wants } = request;
	if (flat === undefined || !(wants.totals || wants.whole)) return ask(request);
	const [mine, theirs] = await Promise.all([
		ask({ ...request, wants: { ...wants, totals: false, whole: false } }),
		ask(flat),
	]);
	return withTotalsOf(mine, theirs, wants);
}

/** The request for a query and, with `totalsOf`, the one its totals and whole are read from. */
function requestsOf(
	input: EngineInput,
	span: Span | undefined,
	compare: ProviderRead["compare"],
	totalsOf: WireQuery | undefined,
) {
	const request = readOf(input, span, compare);
	if (totalsOf === undefined) return { request, flat: undefined };
	return { request, flat: readOf({ ...input, query: totalsQuery(totalsOf) }, span, compare) };
}

/**
 * What a request is read around: `totalsOf`, the query its totals and whole are read from
 * (`uncutQuery`), and `period`, the comparison period of the grained query a fold is the whole
 * of, which the fold compares over instead of its own.
 */
type Around = { totalsOf?: WireQuery | undefined; period?: ReturnType<typeof comparisonQuery> };

async function priorAggregates(
	input: EngineInput,
	at: { provider: QueryProvider; context: ReadContext },
	read: Read,
	period: NonNullable<Around["period"]>,
): Promise<Read> {
	const { now, before } = read;
	if (!before || !readsPrevious(input.query)) return read;
	if (before.totals?.length === 0) {
		const whole = queryMeasures(input, input.query).map(
			({ def }): Cell => (def.kind === "count" ? { t: "int", v: "0" } : null),
		);
		return { now, before: { ...before, whole, other: [{ bucket: null, key: [], cells: whole }] } };
	}
	if (now.other === undefined || now.other.length === 0) return read;
	const { dimensions = [], order: _order, total: _total, calc: _calc, ...flat } = period.query;
	const members = dimensions.map((d) => d.member);
	const outside = otherFilter({ members, kept: keysOf(now.rows) });
	const filters = flat.filters === undefined ? outside : { all: [flat.filters, outside] };
	const request = readOf({ ...input, query: { ...flat, filters } }, period.span);
	const given = await answerTo(at, request);
	const other = checkProviderAnswer(input.model, request, given).now.rows;
	return { now, before: { ...before, other } };
}

/** One request to the provider, its answer read as the engine's. */
async function provideAsked(
	input: EngineInput,
	provider: QueryProvider,
	context: ReadContext,
	around: Around,
): Promise<Ran> {
	const { query, model, principal } = input;
	const access = { model, principal, locks: input.locks ?? [], required: input.required ?? [] };
	if (!readable(planAccess(access, query.source), query.source))
		return { answer: { rows: [], unreadable: true }, sources: [query.source] };
	const span = spanOf(input, query);
	const second = around.period ?? (span && comparisonQuery(query, span, input.calendar));
	const { request, flat } = requestsOf(input, span, second?.range, around.totalsOf);
	const at = { provider, context };
	const given = await answerTo(at, request, flat);
	const levels = checkProviderAnswer(model, request, given);
	const read = second ? await priorAggregates(input, at, levels, second) : levels;
	const ctx = { model, query, span, calendar: input.calendar, maxRows: request.maxRows };
	const answer = answerOf(ctx, read, second);
	return {
		answer: given.truncated === true ? { ...answer, truncated: true } : answer,
		sources: [query.source],
		...(span === undefined ? {} : { range: rangeOf(span) }),
	};
}
