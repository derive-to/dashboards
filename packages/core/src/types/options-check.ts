import type { Doc } from "../document/types";
import type { StartCheckCode, StartRefusalCode } from "../error/codes";
import { nearest } from "../model/validate/fields";
import { LIBRARY_WIDGET_KINDS } from "./dashboard";
import type { DashOptions } from "./options";
import type { Issue } from "./primitives";

// How `deriveDashboards` refuses to start: one error, `StartError`, with a code from the
// registry and every problem at its path. The options themselves are checked by one schema,
// `dashOptionsSchema` in the schema entry; what needs the model or the other options is here.

/** The shortest `secret` taken: as many bytes as the 256-bit keys made from it. */
export const MIN_SECRET_BYTES = 32;

/** One problem with the options, at its path from the options' root. */
export type StartIssue = { readonly path: readonly (string | number)[]; readonly message: string };

/** The issues as lines, each led by its path. */
function lines(issues: readonly StartIssue[]): string {
	return issues
		.map(({ path, message }) => (path.length === 0 ? message : `${path.join(".")}: ${message}`))
		.join("\n");
}

/**
 * Why `deriveDashboards` did not start: `code` says which check refused (`START_REFUSALS`, or
 * `DOCUMENT_INVALID` for a code dashboard), and `issues` each problem at its path in the options.
 * Every start-up refusal is one of these; `AccessOptionError` and `DashboardDocumentError` are
 * kinds of it.
 */
export class StartError extends Error {
	readonly code: StartRefusalCode;
	readonly issues: readonly StartIssue[];
	constructor(
		code: StartRefusalCode,
		issues: readonly StartIssue[],
		options?: { message?: string; cause?: unknown },
	) {
		super(options?.message ?? lines(issues), { cause: options?.cause });
		this.name = "StartError";
		this.code = code;
		this.issues = issues;
	}
}

/** Refuses to start with these issues, under this code; nothing when there are none. */
export function refuseStart(code: StartCheckCode, issues: readonly StartIssue[]): void {
	if (issues.length > 0) throw new StartError(code, issues);
}

/** Each code dashboard whose key another one before it has, at its key: the second is never shown. */
export function dashboardKeyIssues(dashboards: readonly { key: string }[]): StartIssue[] {
	const keys = dashboards.map((d) => d.key);
	return keys.flatMap((key, at) => {
		const first = keys.indexOf(key);
		return first === at
			? []
			: [
					{
						path: ["dashboards", at, "key"],
						message: `The dashboard "${key}" is defined twice (dashboards ${first} and ${at}); each code dashboard has its own key.`,
					},
				];
	});
}

/**
 * Each layout entry of a document that names a widget the document does not have, at its path,
 * with the widget it most likely meant. A stored document's layout is repaired when it is read; a
 * code dashboard's is the host's own code, so the entry is a mistake to fix.
 */
export function layoutWidgetIssues(doc: Doc): Issue[] {
	const ids = Object.keys(doc.widgets);
	return doc.tabs.flatMap((tab, t) =>
		tab.layout.flatMap(({ widget }, at): Issue[] => {
			if (Object.hasOwn(doc.widgets, widget)) return [];
			const near = nearest(widget, ids);
			const meant = near === undefined ? "" : ` Did you mean "${near}"?`;
			const there = ids.length === 0 ? "It has none." : `Its widgets are ${ids.join(", ")}.`;
			return [
				{
					code: "DOCUMENT_INVALID",
					path: ["tabs", t, "layout", at, "widget"],
					message: `"${widget}" is not a widget of the dashboard.${meant} ${there}`,
				},
			];
		}),
	);
}

/**
 * Each code dashboard's widget whose kind no renderer draws: neither the library's nor one of
 * `widgetKinds`. Left alone it would be drawn as a table, with no word.
 */
export function widgetKindIssues(options: DashOptions): StartIssue[] {
	const kinds = [...LIBRARY_WIDGET_KINDS, ...(options.widgetKinds ?? [])];
	return (options.dashboards ?? []).flatMap(({ key, document: doc }, at) =>
		Object.entries(doc.widgets)
			.filter(([, widget]) => !kinds.includes(widget.kind))
			.map(([id, { kind }]) => {
				const near = nearest(kind, kinds);
				const meant = near === undefined ? "" : ` Did you mean "${near}"?`;
				return {
					path: ["dashboards", at, "document", "widgets", id, "kind"],
					message: `The dashboard "${key}" has a widget "${id}" of kind "${kind}", which no renderer draws.${meant} The kinds are ${kinds.join(", ")}; add your own renderers' kinds to \`widgetKinds\`.`,
				};
			}),
	);
}
