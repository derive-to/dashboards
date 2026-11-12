import type { Issue } from "../../types/primitives";
import type { Model } from "../types";
import { nameIssues, when } from "./issues";
import { rowPolicyIssues } from "./policy";
import { sourceIssues } from "./source";
import { viaCycleIssues } from "./via";

/**
 * Checks a model without touching a database. Returns every problem found. An empty list
 * means the model is valid.
 *
 * It does not check what needs the catalog (keys, column types, collations). That is the
 * job of the `check` command.
 */
export function validateModel(model: Model): Issue[] {
	const sources = Object.entries(model.sources ?? {});
	return [
		...headerIssues(model),
		...Object.entries(model.policies ?? {}).flatMap(([name, policy]) => [
			...nameIssues(name, ["policies", name]),
			...rowPolicyIssues(policy, ["policies", name]),
		]),
		...when(sources.length === 0, "SOURCES_EMPTY", ["sources"], "A model needs a source."),
		...sources.flatMap(([name, source]) => sourceIssues(model, name, source)),
		...viaCycleIssues(model),
	];
}

function headerIssues(model: Model): Issue[] {
	const keys = model.tenant?.keys ?? [];
	return [
		...when(model.version !== 1, "MODEL_VERSION", ["version"], "The model version must be 1."),
		...when(
			keys.length === 0,
			"TENANT_KEYS_EMPTY",
			["tenant", "keys"],
			"A model needs a tenant key.",
		),
		...keys.flatMap((key, i) => nameIssues(key, ["tenant", "keys", i])),
		...when(
			new Set(keys).size !== keys.length,
			"TENANT_KEYS_DUPLICATE",
			["tenant", "keys"],
			"Tenant keys must be unique.",
		),
		...when(
			"dimensions" in model && model.dimensions !== undefined,
			"SHARED_DIMENSIONS_RESERVED",
			["dimensions"],
			"Shared dimensions are reserved and cannot be declared yet.",
		),
	];
}
