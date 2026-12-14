import type { Issue } from "../../types/primitives";
import type { Noun, RecordsHint } from "../hints";
import type {
	JoinDef,
	Model,
	PolicyBinding,
	PolicyRule,
	RowPolicy,
	SourceDef,
	TenantBinding,
	ViewerMatch,
} from "../types";
import {
	byKey,
	fields,
	lacking,
	listOf,
	mapOf,
	orFalse,
	orWord,
	orWords,
	wordOrList,
} from "./fields";
import { DIMENSION, MEASURE } from "./known-members";
import { fieldsOf, filter, policyFilter } from "./known-nested";

// Every object of a model and the fields it may hold. Each list is tied to its type in
// `model/types.ts`: a field added to a type and not here, or here and not in the type, does not
// compile. Maps by name (sources, measures, tenant columns, tones) hold any name. A value that
// must be an object, a map or a list and is something else is named too.

const WHEN = fields("a rule's when", fieldsOf<ViewerMatch>()(["channel", "roles", "attribute"]), {
	channel: wordOrList("a rule's channel"),
	roles: listOf("a rule's roles"),
	attribute: fields(
		"a rule's attribute",
		fieldsOf<NonNullable<ViewerMatch["attribute"]>>()(["key", "in"]),
		{ in: listOf("an attribute's in") },
	),
});
const RULE = fields("a row rule", fieldsOf<PolicyRule>()(["name", "when", "allow"]), {
	when: WHEN,
	allow: orWords("a row rule's allow", ["all", "none"], policyFilter),
});
const POLICY = fields("a policy", fieldsOf<RowPolicy>()(["rules"]), {
	rules: listOf("a policy's rules", RULE),
});

const TENANT = fieldsOf<TenantBinding>()(["columns", "via", "shared"]);
const POLICY_BINDING = fieldsOf<Exclude<PolicyBinding, string>>()(["rules", "via"]);

const SOURCE = fields(
	"a source",
	fieldsOf<SourceDef>()([
		"table",
		"schema",
		"sql",
		"in",
		"key",
		"unproven",
		"time",
		"tenant",
		"policy",
		"acknowledgeOpenPolicy",
		"where",
		"records",
		"label",
		"description",
		"noun",
		"joins",
		"paths",
		"measures",
		"dimensions",
		"segments",
		"limits",
		"params",
		"drill",
	]),
	{
		key: listOf("a source's key"),
		tenant: byKey(
			"a source's tenant",
			Object.fromEntries(TENANT.map((key) => [key, fields("a source's tenant", [key])])),
			lacking("A source's tenant", TENANT),
		),
		policy: orWord(
			byKey(
				"a source's policy",
				{
					rules: POLICY,
					via: fields("a source's policy", ["via"], { via: wordOrList("a policy's via") }),
				},
				lacking("A source's policy", POLICY_BINDING),
			),
		),
		where: filter,
		records: fields(
			"a source's records",
			fieldsOf<RecordsHint>()(["order", "columns", "title", "key", "values", "time"]),
			{},
			{
				link: "records.link was removed: pass itemLinks to deriveDashboards and the React UI instead.",
			},
		),
		noun: fields("a source's noun", fieldsOf<Noun>()(["one", "other"])),
		joins: mapOf(
			"a source's joins",
			fields("a join", fieldsOf<JoinDef>()(["to", "on", "relationship", "pick"]), {
				on: listOf("a join's on"),
				pick: listOf("a join's pick"),
			}),
		),
		paths: mapOf(
			"a source's paths",
			fields("a path", ["to", "via"], { via: listOf("a path's joins") }),
		),
		measures: mapOf("a source's measures", MEASURE),
		dimensions: mapOf("a source's dimensions", DIMENSION),
		segments: mapOf("a source's segments", filter),
		limits: fields(
			"a source's limits",
			fieldsOf<NonNullable<SourceDef["limits"]>>()(["maxWindowDays"]),
		),
		drill: orFalse(
			fields(
				"a source's drill",
				fieldsOf<Exclude<NonNullable<SourceDef["drill"]>, false>>()(["prefer"]),
				{ prefer: listOf("a source's drill.prefer") },
			),
		),
	},
);

const MODEL = fields(
	"the model",
	fieldsOf<Model>()(["version", "tenant", "policies", "sources", "dimensions"]),
	{
		tenant: fields("the model's tenant", fieldsOf<NonNullable<Model["tenant"]>>()(["keys"]), {
			keys: listOf("the model's tenant keys"),
		}),
		policies: mapOf("the model's policies", POLICY),
		sources: mapOf("the model's sources", SOURCE),
	},
);

/** Every field of the model the library does not know, each at its place, with what was likely meant. */
export function fieldIssues(model: Model): Issue[] {
	return MODEL(model, []);
}
