import { EngineError } from "../../error/refusal";
import { answersWhole, withoutGrain } from "../../query/fold";
import { limitedDimensions, segmentCuts } from "../../query/segments";
import type { Cell, WireQuery } from "../../query/types";
import { readsTotal } from "../../result/calc";
import { comparisonQuery } from "../../time/compare";
import { formatTextTime } from "../../time/instant";
import type { Span } from "../../time/range";
import { canonical } from "../../value/canonical";
import { planAccess } from "../access";
import { check, spanOf } from "../checks";
import { readable } from "../context";
import { tenantOf } from "../custom/ask";
import type { ReadContext } from "../custom/request";
import type { Answer, EngineInput, Ran } from "../types";
import { answerOf, rankAnswer } from "./answer";
import { readAnswer } from "./decode";
import type { ProviderRead, ProviderWants, QueryProvider } from "./request";

/**
 * The query shapes a provider is not asked yet (a known gap): a dimension's own Other, which
 * would be one more level per limited dimension. A dimension's own limit is the provider's to
 * apply, as the query's limit is: it keeps the dimension's top values by its ranking, each with
 * all its rows. A provider that answers no Other at all (`other: false`) is never asked for a
 * dimension's either: its top values are shown without it (`withoutOther`).
 */
function refuseUnsupported(query: WireQuery, provider: QueryProvider): void {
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
	if (provider.other === false) return;
	if ((query.dimensions ?? []).some((d) => d.limit !== undefined && d.other === true))
		throw new EngineError(
			"PROVIDER_UNSUPPORTED",
			`"${query.source}" is answered by a provider, which does not answer a dimension's own Other yet.`,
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

const rangeOf = (span: Span) => ({ from: formatTextTime(span.from), to: formatTextTime(span.to) });

/** The request a provider is sent for one engine input. */
function readOf(input: EngineInput, span: Span | undefined, compare: ProviderRead["compare"]) {
	const { query } = input;
	const request: ProviderRead = {
		source: query.source,
		tenant: tenantOf({ input }),
		principal: input.principal,
		calendar: input.calendar,
		query,
		...(span === undefined ? {} : { range: rangeOf(span) }),
		...(compare === undefined ? {} : { compare }),
		lock: input.locks ?? [],
		required: input.required ?? [],
		wants: providerWants(query),
		maxRows: input.maxRows ?? Number.MAX_SAFE_INTEGER,
	};
	return request;
}

/** The levels the request asked for and the answer lacks, by name. */
/**
 * A provider's call, whose failure refuses this tile alone: a refusal it threw itself passes
 * through, and any other error becomes `PROVIDER_FAILED`, with the host's error as its cause.
 */
export async function failsAlone<T>(source: string, run: () => Promise<T>): Promise<T> {
	try {
		return await run();
	} catch (error) {
		if (error instanceof EngineError) throw error;
		throw new EngineError(
			"PROVIDER_FAILED",
			`The host's engine could not answer a query of "${source}".`,
			{ cause: error },
		);
	}
}

function missing(request: ProviderRead, answered: Awaited<ReturnType<QueryProvider["answer"]>>) {
	const asked = [
		["totals", request.wants.totals, answered.totals],
		["whole", request.wants.whole, answered.whole],
		["other", request.wants.other, answered.other],
		["compare", request.compare !== undefined, answered.compare],
	] as const;
	return asked.filter(([, wanted, given]) => wanted && given === undefined).map(([name]) => name);
}

/**
 * Answers a query through a host's provider, in one call: the host computes every level in
 * its own engine, and the library works out the calcs, fills empty buckets and shapes the
 * answer as the engine's. The request is checked as the engine checks it, and a viewer who can
 * read no row of the source is told so without the provider being asked.
 */
export async function provideQuery(
	input: EngineInput,
	provider: QueryProvider,
	context: ReadContext,
): Promise<Ran> {
	check(input);
	refuseUnsupported(input.query, provider);
	const { query } = input;
	if (!answersWhole(query)) return withCuts(query, await provideOnce(input, provider, context));
	// The whole is the query without its grain: one more request, as the engine reads it apart.
	const [own, fold] = await Promise.all([
		provideOnce(input, provider, context),
		provideOnce({ ...input, query: withoutGrain(query) }, provider, context),
	]);
	return withCuts(query, { ...own, answer: withWholeOf(own.answer, fold.answer) });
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

/** The query with no dimension asking for its own Other: each keeps its top values alone. */
function withoutOwnOther(query: WireQuery): WireQuery {
	const dimensions = query.dimensions;
	if (dimensions === undefined || !dimensions.some((d) => d.other === true)) return query;
	return { ...query, dimensions: dimensions.map(({ other: _other, ...d }) => d) };
}

/**
 * A query with Other, for a provider that does not answer it: the top groups without Other
 * (the query's, and each dimension's own), one more read past an ungrained limit to tell whether
 * a group was left out.
 */
function withoutOther(asked: WireQuery): { query: WireQuery; limit?: number } {
	const query = withoutOwnOther(asked);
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
): Promise<Ran> {
	const { order: _order, limit: _limit, other: _other, ...every } = withoutOwnOther(asked.query);
	const ran = await provideAsked({ ...asked, query: every }, provider, context);
	return { ...ran, answer: rankAnswer(asked.query, ran.answer) };
}

/** One request to the provider, for a query with no whole to answer apart. */
async function provideOnce(
	asked: EngineInput,
	provider: QueryProvider,
	context: ReadContext,
): Promise<Ran> {
	if (ranksByCalc(asked.query)) return rankedByCalc(asked, provider, context);
	if (provider.other !== false) return provideAsked(asked, provider, context);
	const { query, limit } = withoutOther(asked.query);
	const ran = await provideAsked({ ...asked, query }, provider, context);
	if (limit === undefined || ran.answer.rows.length <= limit) return ran;
	return {
		...ran,
		answer: { ...ran.answer, rows: ran.answer.rows.slice(0, limit), truncated: true },
	};
}

async function provideAsked(
	input: EngineInput,
	provider: QueryProvider,
	context: ReadContext,
): Promise<Ran> {
	const { query, model, principal } = input;
	const access = { model, principal, locks: input.locks ?? [], required: input.required ?? [] };
	if (!readable(planAccess(access, query.source), query.source))
		return { answer: { rows: [], unreadable: true }, sources: [query.source] };
	const span = spanOf(input, query);
	const second = span === undefined ? undefined : comparisonQuery(query, span, input.calendar);
	const request = readOf(input, span, second?.range);
	const answered = await failsAlone(query.source, () => provider.answer(request, context));
	const lacks = missing(request, answered);
	if (lacks.length > 0)
		throw new EngineError(
			"ANSWER_INVALID",
			`The provider's answer to a query of "${query.source}" lacks ${lacks.join(", ")}, which the request asked for.`,
		);
	const read = readAnswer(model, query, answered);
	const ctx = { model, query, span, calendar: input.calendar, maxRows: request.maxRows };
	const before = second && { range: second.range, span: spanOf(input, second.query) };
	const answer = answerOf(ctx, read, before);
	return {
		answer: answered.truncated === true ? { ...answer, truncated: true } : answer,
		sources: [query.source],
		...(span === undefined ? {} : { range: rangeOf(span) }),
	};
}
