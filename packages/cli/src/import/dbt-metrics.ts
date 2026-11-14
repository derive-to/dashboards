import { type DbtInput, type DbtMetric, filtered } from "./dbt-schema";
import { type DraftMeasure, metaOf } from "./draft";

type Read = ReadonlyMap<string, { source: string; draft: DraftMeasure | undefined }>;
type Simple = Map<string, { source: string; measure: string }>;

const OTHER: Record<string, string> = {
	derived: "a derived metric; add it as a formula on a tile",
	cumulative: "a cumulative metric; add it as a running total on a tile",
	conversion: "a conversion metric, which the model cannot express",
};

/** A simple metric's measure, or why it is not imported. */
function simpleOf(metric: DbtMetric, read: Read): { source: string; measure: string } | string {
	const input = metric.type_params.measure;
	if (input === undefined) return "a simple metric with no measure";
	const found = read.get(input.name);
	if (found?.draft === undefined) return `which reads the measure ${input.name}, not imported`;
	if (filtered(metric.filter) || filtered(input.filter))
		return "a metric with a filter; add it as a measure with a where filter";
	return { source: found.source, measure: input.name };
}

function simpleMetrics(metrics: readonly DbtMetric[], read: Read, notes: string[]): Simple {
	const simple: Simple = new Map();
	for (const metric of metrics.filter((m) => m.type === "simple")) {
		const found = simpleOf(metric, read);
		if (typeof found === "string") notes.push(`Not imported: the metric ${metric.name}, ${found}.`);
		else simple.set(metric.name, found);
	}
	return simple;
}

/** A ratio of two simple metrics of one semantic model, as a ratio measure there; else why not. */
function ratioOf(
	metric: DbtMetric,
	simple: Simple,
): { source: string; draft: DraftMeasure } | string {
	const sides = [metric.type_params.numerator, metric.type_params.denominator];
	const [num, den] = sides;
	if (num === undefined || den === undefined)
		return "a ratio metric with no numerator or denominator";
	const resolve = (input: DbtInput) =>
		filtered(input.filter) ? undefined : simple.get(input.name);
	const [n, d] = [resolve(num), resolve(den)];
	if (n === undefined || d === undefined || filtered(metric.filter))
		return "a ratio of metrics that are not imported or carry filters; add it as a formula on a tile";
	if (n.source !== d.source)
		return `a ratio across semantic models (${n.source}, ${d.source}); add it as a formula on a tile`;
	return {
		source: n.source,
		draft: {
			...metaOf(metric.name, metric.label, metric.description),
			agg: "ratio",
			numerator: num.name,
			denominator: den.name,
		},
	};
}

function add(out: Map<string, DraftMeasure[]>, source: string, drafts: readonly DraftMeasure[]) {
	out.set(source, [...(out.get(source) ?? []), ...drafts]);
}

/** A measure under the name of each simple metric that reads it, or its own when none does. */
function named(
	metrics: readonly DbtMetric[],
	simple: Simple,
	measure: string,
	draft: DraftMeasure,
): DraftMeasure[] {
	const readers = metrics.filter((m) => simple.get(m.name)?.measure === measure);
	if (readers.length === 0) return [draft];
	return readers.map((metric) => ({
		...draft,
		...metaOf(metric.name, metric.label ?? draft.label, metric.description ?? draft.description),
	}));
}

/**
 * Each source's measures: a measure read by simple metrics under each metric's name (dbt's
 * public names), any other under its own; ratio metrics of one source as ratio measures. Every
 * other metric is named in the notes.
 */
export function measuresOf(
	metrics: readonly DbtMetric[],
	read: Read,
	notes: string[],
): Map<string, DraftMeasure[]> {
	const simple = simpleMetrics(metrics, read, notes);
	const out = new Map<string, DraftMeasure[]>();
	for (const [name, { source, draft }] of read)
		if (draft !== undefined) add(out, source, named(metrics, simple, name, draft));
	for (const metric of metrics.filter((m) => m.type !== "simple")) {
		const ratio =
			metric.type === "ratio"
				? ratioOf(metric, simple)
				: (OTHER[metric.type] ?? `a ${metric.type} metric`);
		if (typeof ratio === "string") notes.push(`Not imported: the metric ${metric.name}, ${ratio}.`);
		else add(out, ratio.source, [ratio.draft]);
	}
	return out;
}
