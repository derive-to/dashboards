import type { Issue } from "../../types/primitives";
import { sensitivityOf } from "../sensitive";
import type { Model } from "../types";
import { nameIssues, when } from "./issues";
import { fieldIssues } from "./known";
import { rowPolicyIssues } from "./policy";
import { shapeIssues } from "./shape";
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
	// A shape the later checks cannot read (an unknown kind, a missing field, a list where an
	// object belongs) is named first, on its own: the checks below assume each member is a
	// member. A field the library does not know is named beside every other problem: nothing
	// below reads it.
	const shaped = oncePerPlace([...shapeIssues(model), ...fieldIssues(model)]);
	if (shaped.some((i) => i.code === "MODEL_SHAPE")) return [...headerIssues(model), ...shaped];
	const sources = Object.entries(model.sources ?? {});
	const sensitivity = sensitivityOf(model);
	return [
		...headerIssues(model),
		...shaped,
		...Object.entries(model.policies ?? {}).flatMap(([name, policy]) => [
			...nameIssues(name, ["policies", name]),
			...rowPolicyIssues(policy, ["policies", name]),
		]),
		...when(sources.length === 0, "SOURCES_EMPTY", ["sources"], "A model needs a source."),
		...sources.flatMap(([name, source]) => sourceIssues({ model, name, source, sensitivity })),
		...viaCycleIssues(model),
	];
}

/** Each problem once: the shape check and the field check may both name a value that is not an object. */
function oncePerPlace(issues: readonly Issue[]): Issue[] {
	const place = (i: Issue) => `${i.code} ${i.path.join(".")}`;
	return issues.filter((i, at) => issues.findIndex((j) => place(j) === place(i)) === at);
}

function headerIssues(model: Model): Issue[] {
	// Read as a list only when it is one: the field check names a tenant or keys of another shape.
	const given: unknown = model.tenant?.keys;
	const keys: readonly string[] = Array.isArray(given) ? given : [];
	return [
		...when(model.version !== 1, "MODEL_VERSION", ["version"], "The model version must be 1."),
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
