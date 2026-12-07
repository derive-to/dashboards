import type {
	BoundFilter,
	MetaResponse,
	QueryAnswer,
	QueryLine,
	WireQuery,
} from "@derive-to/dashboards-core";
import { answerSchemas } from "@derive-to/dashboards-core/schema";
import { isRecord } from "../format";
import { type Ask, refusalOf } from "./ask";
import type { Checked } from "./check";
import type { PageIssue } from "./issues";

/** The most queries `/query/batch` takes in one call. */
const BATCH = 50;

/** One query to run: whose it is (by its place in the checked list) and what it asks. */
type Job = { at: number; label: string; name: string; wire: WireQuery };

/** Each element's answers by query name, in the order of the checked list. */
export type Answers = readonly ReadonlyMap<string, QueryAnswer>[];

const failed = (job: Job, code: string, message: string): PageIssue => ({
	id: job.label,
	path: ["queries", job.name],
	code,
	message,
	severity: "error",
});

const isLines = (value: unknown): value is readonly QueryLine[] =>
	Array.isArray(value) && value.every((line) => isRecord(line));

/** A job and what came of it: its answer, or the issue that says why none came. */
type Result = { job: Job; answer?: QueryAnswer; issue?: PageIssue };

/** One batch's answers, by job, or the issue for each that did not come. */
async function batch(ask: Ask, jobs: readonly Job[]): Promise<Result[]> {
	try {
		const lines = await ask("/query/batch", { queries: jobs.map((j) => j.wire) });
		if (!isLines(lines)) throw new Error("/query/batch did not answer with lines.");
		return jobs.map((job, i) => {
			const line = lines.find((l) => "i" in l && l.i === i);
			if (line === undefined || !("ok" in line))
				return { job, issue: failed(job, "ANSWER_MISSING", "No answer came for this query.") };
			if (!line.ok) return { job, issue: failed(job, line.error.code, line.error.message) };
			if (!answerSchemas["/query/run"].safeParse(line.result).success)
				return { job, issue: failed(job, "ANSWER_INVALID", "The answer is not a query's answer.") };
			return { job, answer: line.result };
		});
	} catch (refused) {
		const { code, message } = refusalOf(refused);
		return jobs.map((job) => ({ job, issue: failed(job, code, message) }));
	}
}

/** Each element's answers by query name, read off the results once. */
function byElement(elements: number, results: readonly Result[]): Answers {
	const answers = Array.from({ length: elements }, () => new Map<string, QueryAnswer>());
	for (const { job, answer } of results)
		if (answer !== undefined) answers[job.at]?.set(job.name, answer);
	return answers;
}

/** Runs every query of every checked element, `BATCH` at a time, one batch after another. */
export async function runAll(ask: Ask, checked: readonly Checked[]) {
	const jobs = checked.flatMap((c, at) =>
		c.queries.map(({ name, wire }) => ({ at, label: c.label, name, wire })),
	);
	const results: Result[] = [];
	for (let i = 0; i < jobs.length; i += BATCH)
		// oxlint-disable-next-line eslint/no-await-in-loop -- one batch after another, as the endpoint caps each
		results.push(...(await batch(ask, jobs.slice(i, i + BATCH))));
	return {
		answers: byElement(checked.length, results),
		issues: results.flatMap((r) => (r.issue === undefined ? [] : [r.issue])),
	};
}

/** Every name the viewer knows a source, field or join by, from `/meta`, by id. */
function labelsOf(meta: MetaResponse): Map<string, string> {
	const labels = new Map<string, string>();
	for (const source of meta.sources) {
		labels.set(source.name, source.label);
		for (const member of [...source.measures, ...source.dimensions])
			labels.set(member.id, member.label);
	}
	for (const source of meta.sources)
		for (const join of source.joins) {
			labels.set(join.name, join.label);
			const target = meta.sources.find((s) => s.name === join.source);
			for (const d of target?.dimensions ?? [])
				labels.set(
					`${source.name}.${join.name}${d.id.slice(join.source.length)}`,
					`${join.label} ${d.label.toLowerCase()}`,
				);
		}
	return labels;
}

const isMeta = (value: unknown): value is MetaResponse =>
	isRecord(value) && Array.isArray(value["sources"]);

/** The names `/meta` gives, or a warning that the working blocks will show ids instead. */
export async function readLabels(ask: Ask) {
	try {
		const meta = await ask("/meta");
		if (!isMeta(meta)) throw new Error("/meta did not answer with sources.");
		return { labels: labelsOf(meta), issues: [] };
	} catch (refused) {
		const { code, message } = refusalOf(refused);
		const issue: PageIssue = {
			id: "page",
			path: [],
			code,
			message: `The names of sources and fields could not be read, so ids are shown: ${message}`,
			severity: "warning",
		};
		return { labels: new Map<string, string>(), issues: [issue] };
	}
}

/** Every field and join a filter names. */
function namedBy(filter: BoundFilter): string[] {
	if ("all" in filter) return filter.all.flatMap(namedBy);
	if ("any" in filter) return filter.any.flatMap(namedBy);
	if ("not" in filter) return namedBy(filter.not);
	if ("some" in filter) return [filter.some.join, ...namedBy(filter.some.where)];
	if ("none" in filter) return [filter.none.join, ...namedBy(filter.none.where)];
	return [filter.member];
}

/** The names an answer's working block shows: its sources and what its filter names. */
export function labelsFor(
	answer: QueryAnswer,
	labels: ReadonlyMap<string, string>,
): Record<string, string> {
	const ids = [...answer.receipt.sources, ...namedBy(answer.receipt.filter)];
	return Object.fromEntries(
		ids.flatMap((id) => {
			const label = labels.get(id);
			return label === undefined ? [] : [[id, label]];
		}),
	);
}
