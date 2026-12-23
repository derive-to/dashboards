import {
	controlFieldIssues,
	type DashOptions,
	type Doc,
	dashboardKeyIssues,
	displayOf,
	documentDisplayIssues,
	documentKindIssues,
	type Issue,
	kindsWith,
	layoutWidgetIssues,
	type Model,
	refuseStart,
	resolveDimension,
	StartError,
} from "@derive-to/dashboards-core";
import { loadDocument } from "@derive-to/dashboards-core/schema";

function declaredValues(
	model: Model,
	source: string,
	member: string,
): readonly string[] | undefined {
	const dimension = resolveDimension(model, source, member)?.dimension;
	if (dimension?.kind !== "string" || typeof dimension.values === "string") return;
	return dimension.values;
}

/** Declared filter choices can catch an authoring typo. Rows may still contain other values. */
function comparisonKeyHints(doc: Doc, model: Model): string[] {
	return Object.entries(doc.widgets).flatMap(([id, widget]) => {
		if (widget.kind !== "table") return [];
		const groups = displayOf("table", widget.display).comparisons;
		const query = widget.queries["main"];
		const member = query?.dimensions?.[0]?.member;
		if (!groups || !query || member === undefined) return [];
		const choices = declaredValues(model, query.source, member);
		if (!choices) return [];
		return Object.keys(groups)
			.filter((key) => !choices.includes(key))
			.map(
				(key) =>
					`widgets.${id}.display.comparisons: "${key}" is outside the declared choices for "${member}" (${choices.join(", ")}). This action appears only on an exact group value match.`,
			);
	});
}

/**
 * A code dashboard's document the server cannot start with: a kind of `StartError`, code
 * DOCUMENT_INVALID, its issues at their paths in the document.
 */
export class DashboardDocumentError extends StartError {
	override readonly code = "DOCUMENT_INVALID";
	override readonly issues: readonly Issue[];
	readonly dashboardKey: string;
	constructor(dashboardKey: string, reason: string, issues: readonly Issue[]) {
		const problems = issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
		super("DOCUMENT_INVALID", issues, {
			message: `The dashboard "${dashboardKey}" ${reason}: ${problems}`,
		});
		this.name = "DashboardDocumentError";
		this.issues = issues;
		this.dashboardKey = dashboardKey;
	}
}

/** Each layout entry naming a widget the document lacks, read before a layout is repaired. */

/**
 * Code-defined dashboards are checked when the handler is made, not when a viewer opens one: an
 * invalid document, a layout entry for a widget it lacks, or a key another one has stops the
 * server with every problem named.
 */
export function checkedDashboards(
	options: DashOptions,
	model: DashOptions["model"],
): CheckedDashboard[] {
	const dashboards = options.dashboards ?? [];
	const kinds = kindsWith(options.kinds);
	refuseStart("DASHBOARD_KEY_DUPLICATE", dashboardKeyIssues(dashboards));
	return dashboards.map((d) => {
		const loaded = loadDocument(d.document);
		if (!loaded.ok)
			throw new DashboardDocumentError(d.key, "is not a valid document", loaded.issues);
		const missing = layoutWidgetIssues(loaded.written);
		if (missing.length > 0)
			throw new DashboardDocumentError(d.key, "lays out widgets it does not have", missing);
		// A code-defined dashboard is the host's own code: an option of the wrong type, or one that
		// names a value its query does not have, is a mistake to fix, so it stops the server too.
		// A stored one is read as it is (`displayOf`).
		const wrong = documentDisplayIssues(loaded.doc, model);
		if (wrong.length > 0)
			throw new DashboardDocumentError(d.key, "has display options to fix", wrong);
		const unfit = documentKindIssues(loaded.doc, kinds);
		if (unfit.length > 0)
			throw new DashboardDocumentError(d.key, "has widgets their kinds refuse", unfit);
		// A filter on a field the model does not have narrows nothing and says nothing: a
		// mistake to fix too. The host wrote the model, so a typo is offered any field it shows.
		const fields = controlFieldIssues(loaded.doc.controls, model, () => true).map((found) => ({
			...found,
			path: ["controls", ...found.path],
		}));
		if (fields.length > 0) throw new DashboardDocumentError(d.key, "has filters to fix", fields);
		for (const hint of comparisonKeyHints(loaded.doc, model)) {
			// oxlint-disable-next-line no-console -- a nonfatal setup diagnostic for the host registering this dashboard.
			console.warn(`Dashboard "${d.key}": ${hint}`);
		}
		return { key: d.key, document: loaded.doc };
	});
}

/** A code dashboard as the server checked it at start: its document loaded, every default filled in. */
export type CheckedDashboard = { key: string; document: Doc };

/** A checked code dashboard's document by key; none when no code dashboard has the key. */
export const codeDocument = (dashboards: readonly CheckedDashboard[], key: string) =>
	dashboards.find((d) => d.key === key)?.document;
