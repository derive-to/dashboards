import { isViewerRef } from "../../query/filter";
import type { Issue } from "../../types/primitives";
import { policyBinding } from "../defaults";
import type { Model, PolicyFilter, PolicyRule, RowPolicy, SourceDef } from "../types";
import { opIssues } from "./filter";
import { issue, type Path, when } from "./issues";
import { viaJoinIssues } from "./via";

/** A source's row policy; left out, it is "all". */
export function policyBindingIssues(model: Model, name: string, source: SourceDef): Issue[] {
	const path: Path = ["sources", name, "policy"];
	const policy = policyBinding(source);
	if (policy === "all") return openPolicyIssues(model, name, source, path);
	if (typeof policy === "string") {
		const known = model.policies?.[policy] !== undefined;
		return when(!known, "POLICY_UNKNOWN", path, `There is no policy named "${policy}".`);
	}
	if (!("via" in policy)) return rowPolicyIssues(policy, path);
	const joins = typeof policy.via === "string" ? [policy.via] : policy.via;
	return [
		...when(joins.length === 0, "VIA_EMPTY", [...path, "via"], "A via needs at least one join."),
		...joins.flatMap((joinName) => viaJoinIssues(source, joinName, [...path, "via"])),
	];
}

/** An open source joined to a restricted one must say it means to be open. */
function openPolicyIssues(model: Model, name: string, source: SourceDef, path: Path): Issue[] {
	if (source.acknowledgeOpenPolicy) return [];
	const restricted = Object.entries(source.joins ?? {}).find(([, join]) => {
		const target = model.sources[join.to];
		return target !== undefined && policyBinding(target) !== "all";
	});
	if (!restricted) return [];
	const [joinName, join] = restricted;
	return [
		issue(
			"OPEN_POLICY_UNACKNOWLEDGED",
			path,
			`"${name}" allows every row but joins "${join.to}" (through "${joinName}"), which does not. Give "${name}" a policy, or set acknowledgeOpenPolicy.`,
		),
	];
}

export function rowPolicyIssues(policy: RowPolicy, path: Path): Issue[] {
	if (policy.rules === undefined)
		return [issue("POLICY_RULES_MISSING", path, "A policy needs a list of rules.")];
	const names = policy.rules.flatMap((rule) => (rule.name === undefined ? [] : [rule.name]));
	const duplicate = names.find((n, i) => names.indexOf(n) !== i);
	return [
		...when(
			duplicate !== undefined,
			"POLICY_RULE_NAME_DUPLICATE",
			[...path, "rules"],
			`Two rules are named "${duplicate}".`,
		),
		...policy.rules.flatMap((rule, i) => ruleIssues(rule, [...path, "rules", i])),
	];
}

function channelsOf(rule: PolicyRule): readonly string[] {
	const channel = rule.when?.channel;
	if (channel === undefined) return [];
	return typeof channel === "string" ? [channel] : channel;
}

function ruleIssues(rule: PolicyRule, path: Path): Issue[] {
	const channels = channelsOf(rule);
	const offUser = channels.some((c) => c !== "user");
	const filter = rule.allow === "all" || rule.allow === "none" ? undefined : rule.allow;
	return [
		...when(
			channels.includes("server") && rule.name === undefined,
			"POLICY_SERVER_RULE_UNNAMED",
			path,
			"A rule for the server channel needs a name.",
		),
		...(filter ? policyFilterIssues(filter, [...path, "allow"], offUser) : []),
	];
}

function policyFilterIssues(filter: PolicyFilter, path: Path, offUser: boolean): Issue[] {
	if ("exists" in filter) {
		return [issue("POLICY_EXISTS_RESERVED", path, "Grant-table policies (exists) are reserved.")];
	}
	if ("all" in filter) {
		return filter.all.flatMap((c, i) => policyFilterIssues(c, [...path, "all", i], offUser));
	}
	if ("any" in filter) {
		return filter.any.flatMap((c, i) => policyFilterIssues(c, [...path, "any", i], offUser));
	}
	if ("not" in filter) return policyFilterIssues(filter.not, [...path, "not"], offUser);
	return [
		...when(!filter.column, "POLICY_COLUMN_MISSING", path, "A policy leaf needs a column."),
		...opIssues(filter.op, [...path, "op"]),
		...when(
			"viewer" in filter && !isViewerRef(filter.viewer),
			"POLICY_VIEWER_REF_INVALID",
			[...path, "viewer"],
			`"${"viewer" in filter ? filter.viewer : ""}" is not a viewer value. Use "id", "roles" or "attributes.<name>".`,
		),
		...when(
			"viewer" in filter && offUser,
			"POLICY_VIEWER_OFF_USER",
			path,
			"This rule applies to a channel with no viewer, so it cannot use a viewer value.",
		),
	];
}
