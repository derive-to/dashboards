import type { PolicyRule, RowPolicy, ViewerMatch } from "../model/types";
import type { Channel, Principal, Viewer } from "../types/viewer";

function channelsOf(when: ViewerMatch | undefined): readonly Channel[] {
	const channel = when?.channel;
	if (channel === undefined) return ["user"];
	return typeof channel === "string" ? [channel] : channel;
}

function attributeValues(viewer: Viewer, key: string): readonly string[] {
	const value = viewer.attributes?.[key];
	if (value === undefined) return [];
	return typeof value === "string" ? [value] : value;
}

/** A rule's roles and attribute conditions. They only ever apply to a signed-in viewer. */
function viewerMatches(when: ViewerMatch | undefined, viewer: Viewer): boolean {
	const roles = when?.roles;
	const attribute = when?.attribute;
	const roleOk = roles === undefined || roles.some((role) => viewer.roles?.includes(role) === true);
	const attributeOk =
		attribute === undefined ||
		attributeValues(viewer, attribute.key).some((value) => attribute.in.includes(value));
	return roleOk && attributeOk;
}

/**
 * Whether a rule applies to a principal. Channel first, with no exceptions:
 *
 * - A rule with no channel is for signed-in users only.
 * - A public link or a server job matches only a rule that names its channel.
 * - A server job also names the rule it runs under, and matches only that rule.
 * - A rule with role or attribute conditions never matches a principal with no viewer.
 */
export function ruleMatches(rule: PolicyRule, principal: Principal): boolean {
	if (!channelsOf(rule.when).includes(principal.channel)) return false;
	if (principal.channel === "user") return viewerMatches(rule.when, principal.viewer);
	const unconditional = rule.when?.roles === undefined && rule.when?.attribute === undefined;
	if (principal.channel === "server") return unconditional && rule.name === principal.rule;
	return unconditional;
}

/** The first rule that applies, with its position. No rule applies means no rows. */
export function selectRule(
	policy: RowPolicy,
	principal: Principal,
): { index: number; rule: PolicyRule } | undefined {
	const index = policy.rules.findIndex((rule) => ruleMatches(rule, principal));
	const rule = policy.rules[index];
	return rule === undefined ? undefined : { index, rule };
}
