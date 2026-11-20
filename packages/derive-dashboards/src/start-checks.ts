import {
	type DashOptions,
	dashOptionProblems,
	defineModel,
	linkTemplateIssues,
	widgetKindProblems,
} from "@derive-to/dashboards-core";
import { drillModel } from "@derive-to/dashboards-core/engine";
import { checkedDashboards } from "./dashboard-documents";
import { checkAccess } from "./grant";
import { isSource } from "./reading";

// Everything checked as the server starts, in one place: a host learns at start what is wrong
// with its options, all at once where it can be, never from a 500 on a request.

/**
 * Every connection the model's sources read is given, and each one given as it is (not per
 * request) is a connection, or the server does not start.
 */
function checkConnections(options: DashOptions): void {
	const missing = [...new Set(Object.values(options.model.sources).map((s) => s.in))].filter(
		(id) => !Object.hasOwn(options.connections, id),
	);
	if (missing.length > 0)
		throw new Error(
			`The model reads ${missing.map((m) => `"${m}"`).join(", ")}, which \`connections\` does not have. Add each as a key of \`connections\`.`,
		);
	const wrong = Object.entries(options.connections).find(
		([, c]) => typeof c !== "function" && !isSource(c),
	);
	if (wrong !== undefined)
		throw new Error(
			`\`connections.${wrong[0]}\` is not a connection. Wrap your database client, postgresConnection({ run, transaction }), or your own data layer, customSource({ answer, records }).`,
		);
}

/**
 * Two plugins with one id would answer each other's paths, and a plugin named like one of the
 * library's calls would hide it under `api`: refuse to start.
 */
export function checkPluginIds(options: DashOptions, taken: readonly string[]): void {
	const ids = (options.plugins ?? []).map((p) => p.id);
	const twice = ids.find((id, i) => ids.indexOf(id) !== i);
	if (twice !== undefined) throw new Error(`Two plugins have the id "${twice}".`);
	const clash = ids.find((id) => taken.includes(id));
	if (clash !== undefined)
		throw new Error(`A plugin's id "${clash}" is a name the library uses under \`api\`.`);
}

/**
 * Each `itemLinks` template names a source of the model and is one core's link filler reads:
 * it starts with "/" or a scheme, and names only {id} and {key.<column>} of that source's key. A
 * misspelling would otherwise only show as links that never appear: refuse to start.
 */
function checkItemLinks(options: DashOptions): void {
	for (const [source, template] of Object.entries(options.itemLinks ?? {})) {
		const def = options.model.sources[source];
		if (def === undefined)
			throw new Error(`itemLinks names "${source}", which is not a source of the model.`);
		const [problem] = linkTemplateIssues(template, def.key);
		if (problem !== undefined) throw new Error(`itemLinks.${source} ${problem}`);
	}
}

/** Start-up problems found together, one per line, or the server starts. */
function refuseProblems(problems: readonly string[]): void {
	if (problems.length > 0) throw new Error(problems.join("\n"));
}

/**
 * The options checked as the server starts: every key one `DashOptions` has (a misspelt one
 * named with the one meant), the secret long enough to be a key, the model, the connections,
 * the item links and the code dashboards, each widget of a kind a renderer draws.
 */
export function checkedOptions(options: DashOptions) {
	// Access first: with no way to answer who may do what, nothing else is worth checking.
	checkAccess(options);
	refuseProblems(dashOptionProblems(options));
	defineModel(options.model);
	checkConnections(options);
	checkItemLinks(options);
	const model = drillModel(options.model);
	const checked = { ...options, dashboards: checkedDashboards(options, model) };
	refuseProblems(widgetKindProblems(checked));
	return { checked, model };
}
