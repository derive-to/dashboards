import {
	createDashEndpoint,
	type DimensionDef,
	type MeasureDef,
	type MetaMember,
	memberLabel,
	parseMemberId,
	type SourceDef,
	type Viewer,
} from "@derive-to/dashboards-core";
import { toolSchemas } from "@derive-to/dashboards-core/schema";
import { authorizeFree } from "../authorize";
import { bodies, bodySchemas, parseWith } from "../body";
import type { Runtime } from "../execute";
import { allows, allowsSensitive } from "../grant";
import { answersOther } from "../reading";
import { nowOf, userOf } from "../request";
import { viewMember } from "./access";
import { memberValues } from "./values";

function dimensionType(def: DimensionDef): MetaMember["type"] {
	if (def.kind === "number" || def.kind === "boolean" || def.kind === "time") return def.kind;
	return def.kind === "expr" ? def.type : "string";
}

function measureType(def: MeasureDef): MetaMember["type"] {
	if (def.kind === "count") return "int";
	if (def.kind === "percentile" || def.kind === "ratio") return "number";
	return def.numeric === "float" ? "number" : "decimal";
}

type Member =
	| { id: string; kind: "measure"; def: MeasureDef }
	| { id: string; kind: "dimension"; def: DimensionDef };

/** A member as the viewer's meta lists it: label, type, and a measure's aggregate and unit. */
function memberMeta(m: Member): MetaMember & { kind: Member["kind"] } {
	const base = {
		id: m.id,
		label: memberLabel(m.id, m.def.label),
		...(m.def.params === undefined ? {} : { params: m.def.params }),
	};
	if (m.kind === "measure")
		return {
			kind: "measure",
			...base,
			type: measureType(m.def),
			aggregate: m.def.kind,
			...unitOf(m.def),
		};
	return {
		kind: "dimension",
		...base,
		type: dimensionType(m.def),
		...staticValues(m.def),
		...hintsOf(m.def),
		...(m.def.drill === false ? { drill: false as const } : {}),
	};
}

/** The hints a filter or a legend reads: value tones, a number's bucket edges and unit. */
function hintsOf(def: DimensionDef): Pick<MetaMember, "tones" | "buckets" | "unit"> {
	return {
		...(def.tones === undefined ? {} : { tones: def.tones }),
		...(def.buckets === undefined ? {} : { buckets: def.buckets }),
		...(def.format?.unit === undefined ? {} : { unit: def.format.unit }),
	};
}

/** The joins a query can group by: to one row each, never to many. */
function oneRowJoins(source: SourceDef) {
	return Object.entries(source.joins ?? {})
		.filter(([, j]) => j.relationship !== "one_to_many")
		.map(([name, j]) => ({ name, label: memberLabel(name), source: j.to }));
}

function unitOf(def: MeasureDef): Pick<MetaMember, "unit"> {
	return "unit" in def && def.unit !== undefined ? { unit: def.unit } : {};
}

/** A dimension's own list of values, when the model gives one. */
function staticValues(def: DimensionDef): Pick<MetaMember, "values" | "labelled"> {
	if (def.kind === "string" && def.shownAs !== undefined)
		return { values: "lookup", labelled: true };
	if (def.kind === "string" && def.values !== undefined)
		return { values: def.values === "lookup" ? "lookup" : def.values };
	return def.kind === "bucket" ? { values: def.labels } : {};
}

/**
 * What a viewer may use: every source and member `can` allows, never hidden or sensitive ones
 * (unless the host allows the sensitive one), with labels, types and value lists. Never a
 * table, column or expression.
 */
async function metaFor(rt: Runtime, viewer: Viewer, request: Request) {
	const { options } = rt;
	const can = (kind: "source" | "member", id: string) =>
		allows(options.access, viewer, "view", { kind, id });
	const shown = (id: string, m: { hidden?: boolean; sensitive?: boolean }) =>
		m.hidden !== true && (m.sensitive !== true || allowsSensitive(options.access, viewer, id));
	const sources = await Promise.all(
		Object.entries(options.model.sources).map(async ([name, source]) => {
			if (!(await can("source", name))) return null;
			const members = [
				...Object.entries(source.measures).map(([n, m]) => ({
					id: `${name}.${n}`,
					def: m,
					kind: "measure" as const,
				})),
				...Object.entries(source.dimensions).map(([n, d]) => ({
					id: `${name}.${n}`,
					def: d,
					kind: "dimension" as const,
				})),
			].filter((m) => shown(m.id, m.def));
			const allowed = await Promise.all(members.map((m) => can("member", m.id)));
			const meta = members.filter((_m, i) => allowed[i] === true).map((m) => memberMeta(m));
			return {
				name,
				label: memberLabel(name),
				measures: meta.filter((m) => m.kind === "measure").map(({ kind: _k, ...m }) => m),
				dimensions: meta.filter((m) => m.kind === "dimension").map(({ kind: _k, ...m }) => m),
				joins: oneRowJoins(source),
				// Said only where it cannot: a builder then offers no Other on a group of this source.
				...(answersOther({ options, request, source: name }) ? {} : { other: false as const }),
			};
		}),
	);
	return { sources: sources.filter((s) => s !== null) };
}

export function metaEndpoints(rt: Runtime) {
	const rendererKinds = rt.options.rendererKinds;
	const renderers =
		rendererKinds === undefined
			? {}
			: { rendererKinds: Object.freeze([...new Set(rendererKinds)].toSorted()) };
	return {
		meta: createDashEndpoint("/meta", {
			method: "GET",
			access: { kind: "signed_in" },
			parse: (input) => parseWith(bodies.list, input),
			handler: ({ principal, request }) => metaFor(rt, userOf(principal).viewer, request),
		}),
		/** The shapes an agent sends, as JSON Schema, to build its tools from. The same for everyone. */
		schemas: createDashEndpoint("/meta/schemas", {
			method: "GET",
			access: { kind: "signed_in" },
			parse: (input) => parseWith(bodies.list, input),
			// Put the short list first so it stays visible in the MCP text response.
			handler: () => ({ ...renderers, ...toolSchemas(), bodies: bodySchemas() }),
		}),
		memberValues: createDashEndpoint("/meta/values", {
			method: "POST",
			access: viewMember,
			parse: (input) => parseWith(bodies.memberValues, input),
			handler: async ({ body, principal, request }) => {
				const user = userOf(principal);
				// The member's closure: for one shown as another, its names too.
				const source = parseMemberId(body.member)?.source ?? "";
				await authorizeFree(rt.options, user.viewer, {
					kind: "aggregate",
					source,
					measures: [],
					dimensions: [{ id: "d1", member: body.member }],
				});
				return memberValues(
					{
						rt,
						request,
						principal: user,
						now: nowOf(rt.options),
						lock: [],
						coverage: { applied: [], dropped: [] },
					},
					body,
				);
			},
		}),
	};
}
