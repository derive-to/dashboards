import type { WireFilter } from "../query/filter";
import type { Issue } from "../types/primitives";
import type {
	DimensionDef,
	Expr,
	MeasureDef,
	Model,
	PolicyBinding,
	PolicyFilter,
	RowPolicy,
	SourceDef,
} from "./types";

const IDENTIFIER = /^[a-z][a-z0-9_]*$/i;
const MAX_EXACT_TERMS = 16;
const MAX_COEFFICIENT = 2 ** 31;

type Path = readonly (string | number)[];

/**
 * Checks a model without touching a database. Returns every problem found. An empty list
 * means the model is valid.
 *
 * What it does not check yet: anything that needs the catalog (keys, column types,
 * collations). That is the job of the `check` command.
 */
export function validateModel(model: Model): Issue[] {
	const issues: Issue[] = [];
	const add = (code: string, path: Path, message: string) => {
		issues.push({ code, path, message });
	};

	if (model.version !== 1) {
		add("MODEL_VERSION", ["version"], "The model version must be 1.");
	}

	const tenantKeys = model.tenant?.keys ?? [];
	if (tenantKeys.length === 0) {
		add("TENANT_KEYS_EMPTY", ["tenant", "keys"], "A model needs at least one tenant key.");
	}
	for (const [i, key] of tenantKeys.entries()) {
		if (!IDENTIFIER.test(key)) {
			add("NAME_INVALID", ["tenant", "keys", i], `"${key}" is not a valid name.`);
		}
	}
	if (new Set(tenantKeys).size !== tenantKeys.length) {
		add("TENANT_KEYS_DUPLICATE", ["tenant", "keys"], "Tenant keys must be unique.");
	}

	if ("dimensions" in model && model.dimensions !== undefined) {
		add(
			"SHARED_DIMENSIONS_RESERVED",
			["dimensions"],
			"Shared dimensions are reserved and cannot be declared yet.",
		);
	}

	const policies = model.policies ?? {};
	for (const [name, policy] of Object.entries(policies)) {
		if (!IDENTIFIER.test(name)) {
			add("NAME_INVALID", ["policies", name], `"${name}" is not a valid name.`);
		}
		checkRowPolicy(policy, ["policies", name], add);
	}

	const sources = model.sources ?? {};
	if (Object.keys(sources).length === 0) {
		add("SOURCES_EMPTY", ["sources"], "A model needs at least one source.");
	}

	for (const [name, source] of Object.entries(sources)) {
		const at: Path = ["sources", name];
		if (!IDENTIFIER.test(name)) {
			add("NAME_INVALID", at, `"${name}" is not a valid name.`);
		}
		checkSource(model, name, source, at, add);
	}

	checkViaCycles(model, add);
	return issues;
}

type Add = (code: string, path: Path, message: string) => void;

function checkSource(model: Model, name: string, source: SourceDef, at: Path, add: Add): void {
	if (!source.table) add("TABLE_MISSING", [...at, "table"], "A source needs a table.");
	if (!source.in) add("CONNECTION_MISSING", [...at, "in"], "A source needs a connection.");
	if (!source.key || source.key.length === 0) {
		add("KEY_MISSING", [...at, "key"], "A source needs a unique key.");
	}

	const joins = source.joins ?? {};
	for (const [joinName, join] of Object.entries(joins)) {
		const jat: Path = [...at, "joins", joinName];
		if (!IDENTIFIER.test(joinName)) {
			add("NAME_INVALID", jat, `"${joinName}" is not a valid name.`);
		}
		const target = model.sources[join.to];
		if (!target) {
			add("JOIN_TARGET_UNKNOWN", [...jat, "to"], `There is no source named "${join.to}".`);
		} else if (target.in !== source.in) {
			add(
				"JOIN_ACROSS_CONNECTIONS",
				[...jat, "to"],
				`"${name}" and "${join.to}" are on different connections and cannot be joined.`,
			);
		}
		if (!join.on || join.on.length === 0) {
			add("JOIN_ON_EMPTY", [...jat, "on"], "A join needs at least one column pair.");
		}
	}

	// Tenancy: required, with no default.
	const tenant = source.tenant;
	if (!tenant) {
		add("TENANT_MISSING", [...at, "tenant"], "Every source must say how it is tied to a tenant.");
	} else if ("columns" in tenant) {
		for (const key of model.tenant.keys) {
			if (!tenant.columns[key]) {
				add(
					"TENANT_COLUMN_MISSING",
					[...at, "tenant", "columns", key],
					`No column is given for the tenant key "${key}".`,
				);
			}
		}
		for (const key of Object.keys(tenant.columns)) {
			if (!model.tenant.keys.includes(key)) {
				add(
					"TENANT_KEY_UNKNOWN",
					[...at, "tenant", "columns", key],
					`"${key}" is not a tenant key of the model.`,
				);
			}
		}
	} else if ("via" in tenant) {
		checkViaJoin(source, tenant.via, [...at, "tenant", "via"], add);
	}

	// Row policy: required, with no default.
	checkPolicyBinding(model, name, source, at, add);

	if (source.where) checkModelFilter(model, name, source.where, [...at, "where"], add);
	for (const [segment, filter] of Object.entries(source.segments ?? {})) {
		checkModelFilter(model, name, filter, [...at, "segments", segment], add);
	}

	const dimensions = source.dimensions ?? {};
	const measures = source.measures ?? {};
	for (const [dimName, dim] of Object.entries(dimensions)) {
		const dat: Path = [...at, "dimensions", dimName];
		if (!IDENTIFIER.test(dimName)) add("NAME_INVALID", dat, `"${dimName}" is not a valid name.`);
		if (dimName in measures) {
			add("MEMBER_NAME_CLASH", dat, `"${dimName}" is both a measure and a dimension.`);
		}
		if (dimName in joins) {
			add("MEMBER_NAME_CLASH", dat, `"${dimName}" is both a join and a dimension.`);
		}
		checkDimension(source, dim, dat, add);
	}
	for (const [measureName, measure] of Object.entries(measures)) {
		const mat: Path = [...at, "measures", measureName];
		if (!IDENTIFIER.test(measureName)) {
			add("NAME_INVALID", mat, `"${measureName}" is not a valid name.`);
		}
		if (measureName in joins) {
			add("MEMBER_NAME_CLASH", mat, `"${measureName}" is both a join and a measure.`);
		}
		checkMeasure(model, name, source, measure, mat, add);
	}

	if (source.time !== undefined) {
		const time = dimensions[source.time];
		if (!time) {
			add("TIME_UNKNOWN", [...at, "time"], `There is no dimension named "${source.time}".`);
		} else if (time.kind !== "time") {
			add("TIME_NOT_TIME", [...at, "time"], `"${source.time}" is not a time dimension.`);
		}
	}

	if (source.records) {
		for (const [i, column] of source.records.columns.entries()) {
			if (!dimensions[column]) {
				add(
					"RECORD_COLUMN_UNKNOWN",
					[...at, "records", "columns", i],
					`There is no dimension named "${column}".`,
				);
			}
		}
		for (const [i, [column]] of source.records.order.entries()) {
			if (!dimensions[column]) {
				add(
					"RECORD_COLUMN_UNKNOWN",
					[...at, "records", "order", i],
					`There is no dimension named "${column}".`,
				);
			}
		}
	}
}

/** A `via` must name a join of this source that reaches at most one parent row. */
function checkViaJoin(source: SourceDef, joinName: string, at: Path, add: Add): void {
	const join = source.joins?.[joinName];
	if (!join) {
		add("VIA_JOIN_UNKNOWN", at, `There is no join named "${joinName}".`);
		return;
	}
	if (join.relationship === "one_to_many") {
		add("VIA_NOT_TO_ONE", at, `"${joinName}" reaches many rows. A via needs a join to one parent.`);
	}
}

function checkPolicyBinding(
	model: Model,
	name: string,
	source: SourceDef,
	at: Path,
	add: Add,
): void {
	const policy: PolicyBinding | undefined = source.policy;
	const pat: Path = [...at, "policy"];
	if (policy === undefined) {
		add(
			"POLICY_MISSING",
			pat,
			'Every source must have a row policy. Use "all" to allow every row.',
		);
		return;
	}
	if (typeof policy === "string") {
		if (policy !== "all" && !model.policies?.[policy]) {
			add("POLICY_UNKNOWN", pat, `There is no policy named "${policy}".`);
		}
	} else if ("via" in policy) {
		const names = typeof policy.via === "string" ? [policy.via] : policy.via;
		if (names.length === 0) add("VIA_EMPTY", [...pat, "via"], "A via needs at least one join.");
		for (const joinName of names) checkViaJoin(source, joinName, [...pat, "via"], add);
	} else {
		checkRowPolicy(policy, pat, add);
	}

	// An open source joined to a restricted one must say it means to be open.
	if (policy === "all" && !source.acknowledgeOpenPolicy) {
		for (const [joinName, join] of Object.entries(source.joins ?? {})) {
			const target = model.sources[join.to];
			if (target && target.policy !== "all") {
				add(
					"OPEN_POLICY_UNACKNOWLEDGED",
					pat,
					`"${name}" allows every row but joins "${join.to}" (through "${joinName}"), which does not. Give "${name}" a policy, or set acknowledgeOpenPolicy.`,
				);
				break;
			}
		}
	}
}

function checkRowPolicy(policy: RowPolicy, at: Path, add: Add): void {
	if (!policy.rules) {
		add("POLICY_RULES_MISSING", at, "A policy needs a list of rules.");
		return;
	}
	const names = new Set<string>();
	for (const [i, rule] of policy.rules.entries()) {
		const rat: Path = [...at, "rules", i];
		if (rule.name !== undefined) {
			if (names.has(rule.name)) {
				add("POLICY_RULE_NAME_DUPLICATE", rat, `Two rules are named "${rule.name}".`);
			}
			names.add(rule.name);
		}
		const channels = rule.when?.channel;
		const channelList =
			channels === undefined ? [] : typeof channels === "string" ? [channels] : channels;
		const offUser = channelList.some((c) => c !== "user");
		if (channelList.includes("server") && rule.name === undefined) {
			add("POLICY_SERVER_RULE_UNNAMED", rat, "A rule for the server channel needs a name.");
		}
		if (rule.allow !== "all" && rule.allow !== "none") {
			checkPolicyFilter(rule.allow, [...rat, "allow"], offUser, add);
		}
	}
}

function checkPolicyFilter(filter: PolicyFilter, at: Path, offUser: boolean, add: Add): void {
	if ("exists" in filter) {
		add(
			"POLICY_EXISTS_RESERVED",
			at,
			"Grant-table policies (exists) are reserved and cannot be used yet.",
		);
		return;
	}
	if ("all" in filter) {
		for (const [i, child] of filter.all.entries()) {
			checkPolicyFilter(child, [...at, "all", i], offUser, add);
		}
		return;
	}
	if ("any" in filter) {
		for (const [i, child] of filter.any.entries()) {
			checkPolicyFilter(child, [...at, "any", i], offUser, add);
		}
		return;
	}
	if ("not" in filter) {
		checkPolicyFilter(filter.not, [...at, "not"], offUser, add);
		return;
	}
	if (!filter.column) add("POLICY_COLUMN_MISSING", at, "A policy leaf needs a column.");
	if ("viewer" in filter && offUser) {
		add(
			"POLICY_VIEWER_OFF_USER",
			at,
			"This rule applies to a channel with no viewer, so it cannot use a viewer value.",
		);
	}
}

/** A filter written in the model may not name a viewer value or a variable. */
function checkModelFilter(
	model: Model,
	sourceName: string,
	filter: WireFilter,
	at: Path,
	add: Add,
): void {
	if ("all" in filter) {
		for (const [i, child] of filter.all.entries()) {
			checkModelFilter(model, sourceName, child, [...at, "all", i], add);
		}
		return;
	}
	if ("any" in filter) {
		for (const [i, child] of filter.any.entries()) {
			checkModelFilter(model, sourceName, child, [...at, "any", i], add);
		}
		return;
	}
	if ("not" in filter) {
		checkModelFilter(model, sourceName, filter.not, [...at, "not"], add);
		return;
	}
	if ("some" in filter || "none" in filter) {
		const key = "some" in filter ? "some" : "none";
		const inner = "some" in filter ? filter.some : filter.none;
		const join = model.sources[sourceName]?.joins?.[inner.join];
		if (!join) {
			add("FILTER_JOIN_UNKNOWN", [...at, key, "join"], `There is no join named "${inner.join}".`);
			return;
		}
		if (join.relationship !== "one_to_many") {
			add(
				"FILTER_JOIN_NOT_TO_MANY",
				[...at, key, "join"],
				`"${inner.join}" does not reach many rows, so some and none do not apply to it.`,
			);
		}
		checkModelFilter(model, join.to, inner.where, [...at, key, "where"], add);
		return;
	}
	if (!("values" in filter)) {
		add(
			"MODEL_FILTER_NOT_BOUND",
			at,
			"A filter in the model cannot use a viewer value or a variable.",
		);
	}
	const member = resolveDimension(model, sourceName, filter.member);
	if (!member) {
		add(
			"FILTER_MEMBER_UNKNOWN",
			[...at, "member"],
			`"${filter.member}" is not a dimension of "${sourceName}".`,
		);
	}
}

/**
 * Finds a dimension from a member id written relative to a source: `source.dim` or
 * `source.join.dim`. One hop only.
 */
export function resolveDimension(
	model: Model,
	sourceName: string,
	memberId: string,
): { source: string; join?: string; dimension: DimensionDef } | undefined {
	const parts = memberId.split(".");
	if (parts[0] !== sourceName) return undefined;
	const source = model.sources[sourceName];
	if (!source) return undefined;
	if (parts.length === 2 && parts[1] !== undefined) {
		const dimension = source.dimensions[parts[1]];
		return dimension ? { source: sourceName, dimension } : undefined;
	}
	if (parts.length === 3 && parts[1] !== undefined && parts[2] !== undefined) {
		const join = source.joins?.[parts[1]];
		if (!join || join.relationship === "one_to_many") return undefined;
		const dimension = model.sources[join.to]?.dimensions[parts[2]];
		return dimension ? { source: join.to, join: parts[1], dimension } : undefined;
	}
	return undefined;
}

function checkDimension(source: SourceDef, dim: DimensionDef, at: Path, add: Add): void {
	switch (dim.kind) {
		case "string":
			if (dim.collation !== "binary" && dim.collation !== "ci") {
				add(
					"COLLATION_MISSING",
					[...at, "collation"],
					'A string dimension must declare "binary" or "ci".',
				);
			}
			break;
		case "ref": {
			const join = source.joins?.[dim.join];
			if (!join) {
				add("REF_JOIN_UNKNOWN", [...at, "join"], `There is no join named "${dim.join}".`);
			} else if (join.relationship === "one_to_many") {
				add(
					"REF_JOIN_TO_MANY",
					[...at, "join"],
					`"${dim.join}" reaches many rows and cannot label one.`,
				);
			}
			break;
		}
		case "bucket": {
			const ascending = dim.edges.every(
				(edge, i) => i === 0 || edge > (dim.edges[i - 1] as number),
			);
			if (dim.edges.length === 0 || !ascending) {
				add("BUCKET_EDGES", [...at, "edges"], "Bucket edges must be a non-empty ascending list.");
			}
			if (dim.labels.length !== dim.edges.length + 1) {
				add(
					"BUCKET_LABELS",
					[...at, "labels"],
					`${dim.edges.length} edges make ${dim.edges.length + 1} buckets, so ${dim.edges.length + 1} labels are needed.`,
				);
			}
			break;
		}
		case "expr":
			checkExpr(source, dim.expr, [...at, "expr"], add);
			break;
		default:
			break;
	}
}

function checkMeasure(
	model: Model,
	sourceName: string,
	source: SourceDef,
	measure: MeasureDef,
	at: Path,
	add: Add,
): void {
	if (measure.kind === "ratio") {
		for (const side of ["numerator", "denominator"] as const) {
			const operand = source.measures[measure[side]];
			if (!operand) {
				add(
					"RATIO_OPERAND_UNKNOWN",
					[...at, side],
					`There is no measure named "${measure[side]}".`,
				);
			} else if (operand.kind === "ratio") {
				add("RATIO_OF_RATIO", [...at, side], "A ratio's operands must be plain aggregates.");
			}
		}
		if (measure.merge !== "none") {
			add(
				"RATIO_MERGE",
				[...at, "merge"],
				'A ratio cannot be merged from parts; its merge must be "none".',
			);
		}
		return;
	}

	if (measure.where) checkModelFilter(model, sourceName, measure.where, [...at, "where"], add);

	if (measure.kind === "count") return;

	if ("partitionBy" in measure && measure.partitionBy !== undefined) {
		if (!source.dimensions[measure.partitionBy]) {
			add(
				"PARTITION_UNKNOWN",
				[...at, "partitionBy"],
				`There is no dimension named "${measure.partitionBy}".`,
			);
		}
	}

	if (typeof measure.of !== "string") {
		checkExpr(source, measure.of, [...at, "of"], add);
	}

	if (measure.kind === "percentile") {
		if (measure.merge !== "none") {
			add(
				"PERCENTILE_MERGE",
				[...at, "merge"],
				'A percentile cannot be merged from parts; its merge must be "none".',
			);
		}
		return;
	}

	const numeric = measure.numeric;
	if (numeric === "float") return;
	if (!Number.isInteger(numeric.scale) || numeric.scale < 0 || numeric.scale > 38) {
		add(
			"NUMERIC_SCALE",
			[...at, "numeric", "scale"],
			"The scale must be a whole number from 0 to 38.",
		);
	}
	if (typeof measure.of !== "string") {
		if (measure.kind === "min" || measure.kind === "max") {
			add(
				"EXACT_MIN_MAX_EXPR",
				[...at, "of"],
				"An exact min or max takes one column, not an expression.",
			);
			return;
		}
		const terms = linearTerms(measure.of);
		if (terms === undefined) {
			add(
				"EXACT_EXPR_NOT_LINEAR",
				[...at, "of"],
				'An exact measure takes a column, a sum or difference of columns, or a column times a whole number. Declare it "float" for anything else.',
			);
		} else {
			if (terms.length > MAX_EXACT_TERMS) {
				add(
					"EXACT_EXPR_TERMS",
					[...at, "of"],
					`An exact expression may have at most ${MAX_EXACT_TERMS} terms.`,
				);
			}
			if (terms.some((t) => Math.abs(t.coefficient) >= MAX_COEFFICIENT)) {
				add(
					"EXACT_EXPR_COEFFICIENT",
					[...at, "of"],
					"A whole-number factor in an exact expression must be below 2^31 in size.",
				);
			}
		}
	}
}

export type LinearTerm = { coefficient: number; column: string };

/**
 * Reads an expression as c1*x1 + c2*x2 + ... with whole-number coefficients. Returns
 * undefined when it is anything else.
 */
export function linearTerms(expr: Expr): LinearTerm[] | undefined {
	if ("col" in expr) return [{ coefficient: 1, column: expr.col }];
	if (!("op" in expr)) return undefined;
	const [left, right] = expr.args;
	if (expr.op === "+" || expr.op === "-") {
		const a = linearTerms(left);
		const b = linearTerms(right);
		if (!a || !b) return undefined;
		const sign = expr.op === "+" ? 1 : -1;
		return [...a, ...b.map((t) => ({ coefficient: t.coefficient * sign, column: t.column }))];
	}
	// "*": one side must be a whole-number literal.
	const literal = wholeNumber(left) ?? wholeNumber(right);
	const other = wholeNumber(left) !== undefined ? right : left;
	if (literal === undefined) return undefined;
	const terms = linearTerms(other);
	return terms?.map((t) => ({ coefficient: t.coefficient * literal, column: t.column }));
}

function wholeNumber(expr: Expr): number | undefined {
	if ("lit" in expr && typeof expr.lit === "number" && Number.isInteger(expr.lit)) return expr.lit;
	return undefined;
}

function checkExpr(source: SourceDef, expr: Expr, at: Path, add: Add): void {
	if ("col" in expr || "lit" in expr) return;
	if ("op" in expr) {
		checkExpr(source, expr.args[0], [...at, "args", 0], add);
		checkExpr(source, expr.args[1], [...at, "args", 1], add);
		return;
	}
	if ("fn" in expr) {
		for (const [i, arg] of expr.args.entries()) checkExpr(source, arg, [...at, "args", i], add);
		return;
	}
	if ("case" in expr) {
		for (const [i, branch] of expr.case.entries()) {
			checkExpr(source, branch.when.left, [...at, "case", i, "when", "left"], add);
			checkExpr(source, branch.then, [...at, "case", i, "then"], add);
		}
		if (expr.else) checkExpr(source, expr.else, [...at, "else"], add);
		return;
	}
	const names = "datePart" in expr ? [expr.of] : [expr.elapsed.start, expr.elapsed.end];
	for (const name of names) {
		const dim = source.dimensions[name];
		if (!dim) {
			add("EXPR_DIMENSION_UNKNOWN", at, `There is no dimension named "${name}".`);
		} else if (dim.kind !== "time") {
			add("EXPR_DIMENSION_NOT_TIME", at, `"${name}" is not a time dimension.`);
		}
	}
}

/** A row is visible through its parent. Following those links must never come back round. */
function checkViaCycles(model: Model, add: Add): void {
	const edges = new Map<string, Set<string>>();
	for (const [name, source] of Object.entries(model.sources ?? {})) {
		const targets = new Set<string>();
		const viaJoins: string[] = [];
		if (source.tenant && "via" in source.tenant) viaJoins.push(source.tenant.via);
		const policy = source.policy;
		if (policy && typeof policy === "object" && "via" in policy) {
			viaJoins.push(...(typeof policy.via === "string" ? [policy.via] : policy.via));
		}
		for (const joinName of viaJoins) {
			const to = source.joins?.[joinName]?.to;
			if (to) targets.add(to);
		}
		edges.set(name, targets);
	}

	const state = new Map<string, "open" | "done">();
	const stack: string[] = [];
	const reported = new Set<string>();
	const visit = (name: string): void => {
		if (state.get(name) === "done") return;
		if (state.get(name) === "open") {
			const cycle = [...stack.slice(stack.indexOf(name)), name];
			const key = [...cycle].sort().join(">");
			if (!reported.has(key)) {
				reported.add(key);
				add(
					"VIA_CYCLE",
					["sources", name],
					`Sources reach each other through via in a loop: ${cycle.join(" -> ")}.`,
				);
			}
			return;
		}
		state.set(name, "open");
		stack.push(name);
		for (const next of edges.get(name) ?? []) visit(next);
		stack.pop();
		state.set(name, "done");
	};
	for (const name of edges.keys()) visit(name);
}
