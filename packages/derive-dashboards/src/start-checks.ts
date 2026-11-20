import {
	type DashOptions,
	linkTemplateIssues,
	refuseStart,
	type StartIssue,
	validateModel,
	widgetKindIssues,
} from "@derive-to/dashboards-core";
import { drillModel } from "@derive-to/dashboards-core/engine";
import { dashOptionIssues } from "@derive-to/dashboards-core/schema";
import { checkedDashboards } from "./dashboard-documents";
import { AccessOptionError } from "./grant";
import { isSource } from "./reading";

// Everything checked as the server starts, in one place: a host learns at start what is wrong
// with its options, all at once where it can be, never from a 500 on a request. Every refusal is
// a `StartError` with a code from the registry (`START_REFUSALS`) and each problem at its path.

/**
 * Every connection the model's sources read is given, and each one given as it is (not per
 * request) is a connection, or the server does not start.
 */
function connectionIssues(options: DashOptions): StartIssue[] {
	const missing = [...new Set(Object.values(options.model.sources).map((s) => s.in))]
		.filter((id) => !Object.hasOwn(options.connections, id))
		.map((id) => ({
			path: ["connections", id],
			message: `The model reads "${id}", which \`connections\` does not have. Add it as a key of \`connections\`.`,
		}));
	const wrong = Object.entries(options.connections)
		.filter(([, c]) => typeof c !== "function" && !isSource(c))
		.map(([id]) => ({
			path: ["connections", id],
			message: `\`connections.${id}\` is not a connection. Wrap your database client, postgresConnection({ run, transaction }), or your own data layer, customSource({ answer, records }).`,
		}));
	return [...missing, ...wrong];
}

/**
 * Two plugins with one id would answer each other's paths, and a plugin named like one of the
 * library's calls would hide it under `api`: refuse to start.
 */
export function checkPluginIds(options: DashOptions, taken: readonly string[]): void {
	const ids = (options.plugins ?? []).map((p) => p.id);
	const issues = ids.flatMap((id, at): StartIssue[] => {
		const path = ["plugins", at, "id"];
		if (ids.indexOf(id) !== at)
			return [{ path, message: `Two plugins have the id "${id}"; each plugin has its own.` }];
		return taken.includes(id)
			? [{ path, message: `A plugin's id "${id}" is a name the library uses under \`api\`.` }]
			: [];
	});
	refuseStart("PLUGIN_ID_INVALID", issues);
}

/**
 * Each `itemLinks` template names a source of the model and is one core's link filler reads:
 * it starts with "/" or a scheme, and names only {id} and {key.<column>} of that source's key. A
 * misspelling would otherwise only show as links that never appear: refuse to start.
 */
function itemLinkIssues(options: DashOptions): StartIssue[] {
	return Object.entries(options.itemLinks ?? {}).flatMap(([source, template]) => {
		const path = ["itemLinks", source];
		const def = options.model.sources[source];
		if (def === undefined)
			return [
				{ path, message: `itemLinks names "${source}", which is not a source of the model.` },
			];
		return linkTemplateIssues(template, def.key).map((message) => ({ path, message }));
	});
}

/**
 * Access first: with no way to answer who may do what, nothing else is worth checking. Its
 * problem is refused as `AccessOptionError`, naming the option; access is never open by default.
 */
function refuseAccess(options: { access?: unknown }, issues: readonly StartIssue[]): void {
	const at = issues.find(({ path }) => path[0] === "access");
	if (at === undefined) return;
	const [, part] = at.path;
	if (part === "can" || part === "sensitive")
		throw new AccessOptionError(`access.${part}`, at.message);
	const none = typeof options.access !== "object" || options.access === null;
	throw new AccessOptionError(
		"access",
		none
			? "deriveDashboards needs `access: { can(viewer, verb, resource) }`: it decides who may do what, and there is no default."
			: at.message,
	);
}

/**
 * The options checked as the server starts: every option against the one options schema (a
 * misspelt key named with the one meant, a value of the wrong type, a secret too short to be a
 * key), the model, the connections, the item links and the code dashboards, each widget of a kind
 * a renderer draws.
 */
export function checkedOptions(options: DashOptions): {
	checked: DashOptions;
	model: ReturnType<typeof drillModel>;
} {
	const issues = dashOptionIssues(options);
	refuseAccess(options, issues);
	refuseStart("OPTIONS_INVALID", issues);
	refuseStart(
		"MODEL_INVALID",
		validateModel(options.model).map(({ path, message }) => ({
			path: ["model", ...path],
			message,
		})),
	);
	refuseStart("CONNECTIONS_INVALID", connectionIssues(options));
	refuseStart("ITEM_LINK_INVALID", itemLinkIssues(options));
	const model = drillModel(options.model);
	const checked = { ...options, dashboards: checkedDashboards(options, model) };
	refuseStart("WIDGET_KIND_UNKNOWN", widgetKindIssues(checked));
	return { checked, model };
}
