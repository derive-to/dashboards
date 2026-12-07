import { type Issue, toWire, type Widget, type WireQuery } from "@derive-to/dashboards-core";
import { parseCommands } from "@derive-to/dashboards-core/schema";
import { CHART, isRecord, VALUE } from "../format";
import { type Ask, refusalOf } from "./ask";
import { type DataElement, type PageMap, readPage } from "./html";
import type { PageIssue } from "./issues";

/** An element whose widget passed: the widget as the schema read it, and each query to run. */
export type Checked = {
	element: DataElement;
	/** How issues name it: its id, else its tag and line. */
	label: string;
	widget: Widget;
	queries: readonly { name: string; wire: WireQuery }[];
};

const WORKING = new Set(["closed", "open", "none"]);
/** What a later version of `<dd-value>` will read, which this one refuses rather than ignores. */
const LATER_VALUE = ["of", "entry", "row"];

const labelOf = (e: DataElement) =>
	e.id === undefined || e.id === "" ? `${e.tag} on line ${String(e.line)}` : e.id;

const error = (id: string, code: string, message: string, path: PageIssue["path"] = []) =>
	({ id, path, code, message, severity: "error" }) satisfies PageIssue;

/** What is wrong with an element's shape: its id, its end tag, its one widget script. */
function shapeIssues(e: DataElement, ids: readonly string[]): PageIssue[] {
	const id = labelOf(e);
	const issues: PageIssue[] = [];
	if (e.id === undefined || e.id.trim() === "")
		issues.push(error(id, "ID_MISSING", `A ${e.tag} needs an id that never changes.`));
	else if (/\s/u.test(e.id)) issues.push(error(id, "ID_INVALID", "An id has no spaces in it."));
	else if (ids.filter((other) => other === e.id).length > 1)
		issues.push(error(id, "ID_DUPLICATE", `The id "${e.id}" is on more than one element.`));
	if (e.inner === undefined)
		issues.push(error(id, "END_TAG_MISSING", `The ${e.tag} has no </${e.tag}>.`));
	if (e.widgets.length !== 1)
		issues.push(
			error(
				id,
				"WIDGET_MISSING",
				`A ${e.tag} holds exactly one <script type="application/json" data-dd="widget">; it has ${String(e.widgets.length)}.`,
			),
		);
	return issues;
}

/** What is wrong with an element's attributes: values the format does not have. */
function attributeIssues(e: DataElement): PageIssue[] {
	const id = labelOf(e);
	const working = e.attributes["working"];
	const issues: PageIssue[] = [];
	if (e.tag === CHART && working !== undefined && !WORKING.has(working))
		issues.push({
			...error(id, "WORKING_INVALID", `working is closed, open or none, not "${working}".`),
			severity: "warning",
		});
	for (const name of LATER_VALUE.filter((n) => e.tag === VALUE && n in e.attributes))
		issues.push(
			error(
				id,
				"VALUE_ATTRIBUTE",
				`A dd-value has no "${name}" in version 1: give it a number widget of its own.`,
			),
		);
	return issues;
}

/** A widget script's JSON, or why it does not read. */
function jsonOf(text: string): { value: unknown } | { problem: string } {
	try {
		return { value: JSON.parse(text) };
	} catch (problem) {
		return { problem: problem instanceof Error ? problem.message : String(problem) };
	}
}

/** The widget, checked by the schema a draft's `widget.add` uses, or its issues by their path. */
function widgetOf(e: DataElement, text: string): { widget?: Widget; issues: PageIssue[] } {
	const id = labelOf(e);
	const read = jsonOf(text);
	if ("problem" in read) return { issues: [error(id, "WIDGET_JSON", read.problem)] };
	const at = { x: 0, y: 0, w: 1, h: 1 };
	const command = { commandId: "page", type: "widget.add", tab: "page", id: "page", at };
	const parsed = parseCommands([{ ...command, widget: read.value }]);
	if (!parsed.ok)
		return {
			issues: parsed.issues.map((i) => error(id, i.code, i.message, i.path.slice(2))),
		};
	const added = parsed.commands[0];
	const widget = added?.type === "widget.add" ? added.widget : undefined;
	if (widget !== undefined && e.tag === VALUE && widget.kind !== "number")
		return {
			issues: [
				error(id, "VALUE_NOT_NUMBER", `A dd-value's widget is a number, not a ${widget.kind}.`, [
					"kind",
				]),
			],
		};
	return widget === undefined ? { issues: [] } : { widget, issues: [] };
}

/** Each named query of a widget in the form that runs, or why one does not resolve. */
function wiresOf(label: string, widget: Widget) {
	const queries: { name: string; wire: WireQuery }[] = [];
	const issues: PageIssue[] = [];
	for (const [name, stored] of Object.entries(widget.queries)) {
		try {
			queries.push({ name, wire: toWire(stored).wire });
		} catch (problem) {
			const message = problem instanceof Error ? problem.message : String(problem);
			issues.push(error(label, "QUERY_INVALID", message, ["queries", name]));
		}
	}
	return { queries, issues };
}

const isIssues = (value: unknown): value is { issues: readonly Issue[] } =>
	isRecord(value) && Array.isArray(value["issues"]);

/** What the endpoint says of one query: each reference that does not resolve, and its suggestion. */
async function validated(ask: Ask, checked: Checked): Promise<PageIssue[]> {
	const each = await Promise.all(
		checked.queries.map(async ({ name, wire }) => {
			try {
				const answer = await ask("/query/validate", { query: wire });
				const issues = isIssues(answer) ? answer.issues : [];
				return issues.map((i) =>
					error(checked.label, i.code, i.message, ["queries", name, ...i.path]),
				);
			} catch (refused) {
				const { code, message } = refusalOf(refused);
				return [error(checked.label, code, message, ["queries", name])];
			}
		}),
	);
	return each.flat();
}

/** One element checked on its own: its shape, its attributes, its widget and its queries' form. */
function checkElement(e: DataElement, ids: readonly string[]) {
	const label = labelOf(e);
	const own = [...shapeIssues(e, ids), ...attributeIssues(e)];
	const script = e.widgets[0];
	if (e.widgets.length !== 1 || script === undefined) return { issues: own };
	const { widget, issues } = widgetOf(e, script.text);
	if (widget === undefined) return { issues: [...own, ...issues] };
	const wires = wiresOf(label, widget);
	const checked: Checked = { element: e, label, widget, queries: wires.queries };
	return { checked, issues: [...own, ...issues, ...wires.issues] };
}

/** A page's issues, and the elements that passed with what each runs: runs nothing. */
export async function checkMap(map: PageMap, ask: Ask) {
	const each = map.elements.map((e) => checkElement(e, map.ids));
	const checked = each.flatMap((c) => (c.checked === undefined ? [] : [c.checked]));
	const asked = await Promise.all(checked.map((c) => validated(ask, c)));
	return { checked, issues: [...each.flatMap((c) => c.issues), ...asked.flat()] };
}

/**
 * Every `<dd-chart>` and `<dd-value>` of a page, checked: each has an id, unique on the page;
 * each holds one widget, which passes the schema a draft's `widget.add` uses; a value's is a
 * number; each query passes the endpoint's `/query/validate`, which names each reference that
 * does not resolve and what it most likely meant. It runs no query.
 */
export async function checkPage(html: string, ask: Ask): Promise<PageIssue[]> {
	return (await checkMap(readPage(html), ask)).issues;
}
