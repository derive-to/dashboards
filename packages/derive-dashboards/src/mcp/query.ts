// dashboards_query: the read-only tool. Five ops cover what an agent asks of dashboards: what
// can be asked, a question, the rows behind it, which dashboards there are, and one read out.
import type { DashOptions, ItemLinks, TileLine, Viewer } from "@derive-to/dashboards-core";
import {
	agentQuerySchema,
	drillStateSchema,
	picksSchema,
	strict,
} from "@derive-to/dashboards-core/schema";
import { z } from "zod";
import { HttpError } from "../http";
import type { DashServer } from "../index";
import { drillRows } from "./drill";
import { answerText, ok, type ToolResult, table } from "./format";
import { dashboardOf, type Missing, resolveQuery, sourceOf } from "./resolve";

/** What the tools need of `deriveDashboards(...)`: its calls, by name and by path. */
export type Callable = Pick<DashServer<DashOptions>, "api" | "call" | "routes"> & {
	options?: { model: unknown; itemLinks?: ItemLinks | undefined };
};

export type QueryContext = {
	dashboards: Callable;
	viewer: Viewer;
	/** The host's context the tool's calls run under, where the host gives one. */
	context?: unknown;
	/** Where each source's items open in the host's app, for a drill's rows. */
	itemLinks?: ItemLinks | undefined;
	/** The link to a dashboard in the host's app, added to what `open` answers. */
	linkFor?: ((dashboardId: string) => string) | undefined;
};

/** Who a tool's call runs as, and under which context: what each server call is given. */
export const callerOf = (c: {
	viewer: Viewer;
	context?: unknown;
}): { viewer: Viewer; context?: unknown } =>
	c.context === undefined ? { viewer: c.viewer } : { viewer: c.viewer, context: c.context };

// Strict: a field this tool does not take (`dashboardId` for `dashboard`, say) is named, not dropped.
export const queryInput = strict({
	op: z
		.enum(["describe", "ask", "rows", "list", "open"])
		.describe(
			"describe: what can be asked (sources, measures, fields). ask: answer a question. rows: the records behind a question, or behind a mark (drill). list: the dashboards. open: one dashboard, every tile answered.",
		),
	query: agentQuerySchema
		.optional()
		.describe(
			"For ask and rows. Sources, measures and fields may be named by id or label. An entry's id is optional: any ids given are renumbered by position (m1, d1, c1...), and references to them in order, rankBy and formulas follow. filters may be a list of conditions, which is all of them.",
		),
	source: z.string().optional().describe("For describe: one source only."),
	dashboard: z.string().optional().describe("For open: the dashboard's title or id."),
	filters: picksSchema
		.optional()
		.describe("For open: values for the dashboard's filters, by control id."),
	drill: drillStateSchema
		.optional()
		.describe(
			"For rows: the rows behind one mark. Take origin, execution and a selection from an answer's drill (ask or open), as { origin, execution, path: [selection], view: { by: 'items' } }.",
		),
	after: z
		.string()
		.optional()
		.describe("For rows of a drill: the next page, from the answer before."),
	limit: z
		.number()
		.int()
		.min(1)
		.max(200)
		.optional()
		.describe("For rows: how many (50 by default)."),
});
export type QueryInput = z.infer<typeof queryInput>;

const meta = (c: QueryContext) => c.dashboards.api.meta({ ...callerOf(c) });
const listed = (c: QueryContext) => c.dashboards.api.listDashboards({ ...callerOf(c) });

async function describe(c: QueryContext, only?: string): Promise<ToolResult> {
	const all = await meta(c);
	const sources = only === undefined ? all.sources : [sourceOf(all, only)];
	const text = sources.map((s) =>
		[
			`## ${s.label} (${s.name})`,
			`Measures: ${s.measures.map((m) => `${m.label} (${m.id}${m.aggregate === undefined ? "" : `, ${m.aggregate}`})`).join("; ")}`,
			`Fields: ${s.dimensions.map((d) => `${d.label} (${d.id}, ${d.type})`).join("; ")}`,
			...(s.joins.length === 0
				? []
				: [`Joins: ${s.joins.map((j) => `${j.label} (${j.name} to ${j.source})`).join("; ")}`]),
		].join("\n"),
	);
	const example = exampleOf(sources[0]);
	const body = [...text, ...(example === undefined ? [] : [example])].join("\n\n");
	return ok(body || "Nothing this viewer may read.", { sources });
}

type Described = Awaited<ReturnType<typeof meta>>["sources"][number];

/**
 * One question to copy: the first source's first measure, by a text field. The first text field
 * usually names each row (one group per row), so a later one is the better grouping.
 */
function exampleOf(source: Described | undefined): string | undefined {
	const measure = source?.measures[0];
	if (source === undefined || measure === undefined) return undefined;
	const text = source.dimensions.filter((d) => d.type === "string");
	const group = text[1] ?? text[0];
	const query = {
		source: source.name,
		measures: [{ id: "m0", measure: measure.id }],
		...(group === undefined ? {} : { dimensions: [{ id: "d0", member: group.id }] }),
	};
	return `Ask like: ${JSON.stringify({ op: "ask", query })}`;
}

/** The question, every name turned into its id. */
async function resolved(c: QueryContext, input: QueryInput) {
	if (input.query === undefined)
		throw new HttpError(
			400,
			"QUERY_INVALID",
			`${input.op} needs a query: a source and at least one measure.`,
		);
	return resolveQuery(await meta(c), { ...input.query, kind: "aggregate" as const });
}

type Resolved = Awaited<ReturnType<typeof resolved>>;

/**
 * The question put to the server, which is the one judge of a name the viewer's catalogue lacks
 * (`resolveQuery`): a member they may not read is refused by it as FORBIDDEN, naming the member,
 * exactly as over HTTP. Only when the server says the question names something that is not
 * there is it refused with the names that would have worked. So an agent can tell "not allowed"
 * from "does not exist".
 */
async function put<T>(
	c: QueryContext,
	input: QueryInput,
	run: (query: Resolved["query"]) => Promise<T>,
): Promise<T> {
	const { query, missing } = await resolved(c, input);
	try {
		return await run(query);
	} catch (error) {
		throw absentOf(missing, error)?.refusal ?? error;
	}
}

/**
 * The name the server's refusal says is not there, among those sent on as the ids they would
 * be: its refusal is QUERY_INVALID and one of its problems names that id. None for any other
 * refusal, which stands as the server gave it.
 */
function absentOf(missing: readonly Missing[], error: unknown): Missing | undefined {
	if (!(error instanceof HttpError) || error.code !== "QUERY_INVALID") return undefined;
	const said = [error.message, ...(error.issues ?? []).map((issue) => issue.message)];
	return missing.find(({ id }) => said.some((text) => text.includes(`"${id}"`)));
}

async function ask(c: QueryContext, input: QueryInput): Promise<ToolResult> {
	const answer = await put(c, input, (query) =>
		c.dashboards.api.queryRun({ body: { query }, ...callerOf(c) }),
	);
	return ok(answerText(answer), answer);
}

async function rows(c: QueryContext, input: QueryInput): Promise<ToolResult> {
	if (input.drill !== undefined) return drillRows(c, input.drill, input);
	const page = await put(c, input, (query) =>
		c.dashboards.api.queryRecords({
			body: { query, limit: input.limit ?? 50 },
			...callerOf(c),
		}),
	);
	const labels = page.columns.map((col) => col.label);
	return ok(table(labels, page.rows), page);
}

async function list(c: QueryContext): Promise<ToolResult> {
	const all = await listed(c);
	const rowsOf = all.dashboards.map((d) => [
		d.title,
		d.id,
		"unpublished" in d ? "draft" : `v${d.version}`,
	]);
	return ok(table(["Dashboard", "Id", "Version"], rowsOf), all);
}

/** Every line a streamed answer gives, read to its end. */
async function collect<T>(stream: AsyncIterable<T>): Promise<T[]> {
	const lines: T[] = [];
	for await (const line of stream) lines.push(line);
	return lines;
}

/** One tile's part of the read-out: its title, then its answer or why it has none. */
function tileText(title: string, line: TileLine | undefined): string {
	if (line === undefined || "done" in line) return `### ${title}\nNo answer.`;
	if (!line.ok) return `### ${title}\n${line.error.code}: ${line.error.message}`;
	return `### ${title}\n${answerText(line.result)}`;
}

/** One dashboard read out: each tile's title and answer, in layout order, and its link. */
async function open(c: QueryContext, input: QueryInput): Promise<ToolResult> {
	const { id } = dashboardOf((await listed(c)).dashboards, input.dashboard ?? "");
	const got = await c.dashboards.api.getDashboard({ body: { dashboardId: id }, ...callerOf(c) });
	const widgets = got.document.tabs
		.flatMap((t) => t.layout.map((item) => item.widget))
		.slice(0, 50);
	const body = {
		dashboardId: id,
		version: got.version,
		tiles: widgets.map((widgetId) => ({ widgetId })),
		...(input.filters === undefined ? {} : { picks: input.filters }),
	};
	const lines =
		widgets.length === 0
			? []
			: await collect(await c.dashboards.api.tiles({ body, ...callerOf(c) }));
	const tiles = widgets.map((widgetId, i) =>
		tileText(
			got.document.widgets[widgetId]?.title ?? widgetId,
			lines.find((l) => "i" in l && l.i === i),
		),
	);
	const link = c.linkFor?.(id);
	const head = `# ${got.document.meta.title}${link === undefined ? "" : `\n${link}`}`;
	return ok([head, ...tiles].join("\n\n"), { dashboard: got, tiles: lines });
}

/** Runs one op of dashboards_query as the viewer. */
export function runQuery(c: QueryContext, input: QueryInput): Promise<ToolResult> {
	if (input.op === "describe") return describe(c, input.source);
	if (input.op === "ask") return ask(c, input);
	if (input.op === "rows") return rows(c, input);
	if (input.op === "list") return list(c);
	return open(c, input);
}
