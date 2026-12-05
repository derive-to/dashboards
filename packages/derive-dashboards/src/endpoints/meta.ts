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
import {
	type Asked,
	type AskedSensitive,
	authorizeFree,
	mayView,
	withoutSensitive,
} from "../authorize";
import { bodies, bodySchemas, parseWith } from "../body";
import type { Runtime } from "../execute";
import { answersOther } from "../reading";
import { told } from "../refusal";
import { nowOf, userOf } from "../request";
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
		...(m.def.aliases === undefined || m.def.aliases.length === 0
			? {}
			: { aliases: m.def.aliases }),
		...(m.def.params === undefined ? {} : { params: m.def.params }),
	};
	if (m.kind === "measure")
		return {
			kind: "measure",
			...base,
			type: measureType(m.def),
			aggregate: m.def.kind,
			...unitOf(m.def),
			...(m.def.quantity === undefined ? {} : { quantity: m.def.quantity }),
		};
	return {
		kind: "dimension",
		...base,
		type: dimensionType(m.def),
		...staticValues(m.def),
		...hintsOf(m.def),
		...(m.def.drill === false ? { drill: false as const } : {}),
		...(m.def.total === false ? { total: false as const } : {}),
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

/** A source's own members, each with its id and kind, hidden ones left out: `hidden` is what `/meta` does not list. */
function listedMembers(name: string, source: SourceDef): Member[] {
	const measures = Object.entries(source.measures).map(
		([n, def]): Member => ({ id: `${name}.${n}`, def, kind: "measure" }),
	);
	const dimensions = Object.entries(source.dimensions).map(
		([n, def]): Member => ({ id: `${name}.${n}`, def, kind: "dimension" }),
	);
	return [...measures, ...dimensions].filter((m) => m.def.hidden !== true);
}

/**
 * Who a listing is for: the request, its viewer, and what the host has answered in it so far:
 * its `can` of each source and member, its `sensitive` of each marked member, and the failures
 * of either it has been told of.
 */
type Listing = {
	rt: Runtime;
	request: Request;
	viewer: Viewer;
	asked: Asked;
	marks: AskedSensitive;
	failures: Set<unknown>;
};

/**
 * The host's answer about one source or member, where its function may throw: a function that
 * throws grants nothing, so that one is withheld, the failure is told to the host (`told`, its
 * `onError`), and the rest of the listing still answers. A listing never fails whole because the
 * host could not answer for one of its entries. One failure is told once, however many entries
 * it withholds: a marked member the host could not answer for withholds every member that
 * shows its column.
 */
async function granted(at: Listing, ask: () => boolean | Promise<boolean>): Promise<boolean> {
	try {
		return await ask();
	} catch (error) {
		if (!at.failures.has(error)) told(at.rt.options, error, at.request);
		at.failures.add(error);
		return false;
	}
}

/**
 * Whether the host lets this viewer use one member: the sensitive rule (the member itself, and
 * each marked member whose column it shows), then `can`.
 */
const usable = (at: Listing, id: string) =>
	granted(at, () => {
		const { options } = at.rt;
		if (withoutSensitive(options, at.viewer, [id], at.marks).length === 0) return false;
		return mayView(options, at.viewer, { kind: "member", id }, at.asked);
	});

/** Whether the host lets this viewer read a source. */
const readable = (at: Listing, id: string) =>
	granted(at, () => mayView(at.rt.options, at.viewer, { kind: "source", id }, at.asked));

/**
 * Whether a source's connection answers Other. The host's connection is looked up here, and one
 * that throws is told and read as answering it: the listing never fails whole for one source.
 */
function answers(at: Listing, source: string): boolean {
	try {
		return answersOther({ options: at.rt.options, request: at.request, source });
	} catch (error) {
		if (!at.failures.has(error)) told(at.rt.options, error, at.request);
		at.failures.add(error);
		return true;
	}
}

/** One source as the viewer's meta lists it, or none when the host does not let them read it. */
async function sourceMeta(at: Listing, name: string, source: SourceDef) {
	// The source first: the host is asked nothing about the members of one the viewer may not read.
	if (!(await readable(at, name))) return null;
	const members = listedMembers(name, source);
	const allowed = await Promise.all(members.map((m) => usable(at, m.id)));
	const meta = members.filter((_m, i) => allowed[i] === true).map((m) => memberMeta(m));
	return {
		name,
		label: source.label ?? memberLabel(name),
		measures: meta.filter((m) => m.kind === "measure").map(({ kind: _k, ...m }) => m),
		dimensions: meta.filter((m) => m.kind === "dimension").map(({ kind: _k, ...m }) => m),
		joins: oneRowJoins(source),
		// Said only where it cannot: a builder then offers no Other on a group of this source.
		...(answers(at, name) ? {} : { other: false as const }),
	};
}

/**
 * What a viewer may use: every source and member `can` allows, never a hidden one, and a
 * sensitive one (marked so, or showing a sensitive member's column) only when the host allows
 * this viewer each member it answers to; with labels, types and value lists. Never a table,
 * column or expression.
 *
 * The host is asked in the order it always was: about a source, then, only for a source the
 * viewer may read, about each member the model does not hide (`sensitive`, then `can`), and
 * about each source, member and marked member once.
 */
async function metaFor(rt: Runtime, request: Request, viewer: Viewer) {
	const at: Listing = {
		rt,
		request,
		viewer,
		asked: new Map(),
		marks: new Map(),
		failures: new Set(),
	};
	const sources = await Promise.all(
		Object.entries(rt.options.model.sources).map(([name, source]) => sourceMeta(at, name, source)),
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
			handler: ({ principal, request }) => metaFor(rt, request, userOf(principal).viewer),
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
			// The handler asks, by the id the member's own source declares it under (`person.name`
			// for `task.owner.name`): the body's spelling is never put to the host.
			access: { kind: "signed_in" },
			parse: (input) => parseWith(bodies.memberValues, input),
			handler: async ({ body, principal, request }) => {
				const user = userOf(principal);
				const asked: Asked = new Map();
				// The member's closure: its source, itself, and for one shown as another, its names.
				const source = parseMemberId(body.member)?.source ?? "";
				const listed = {
					kind: "aggregate" as const,
					source,
					measures: [],
					dimensions: [{ id: "d1" as const, member: body.member }],
				};
				await authorizeFree(rt.options, user.viewer, listed, asked);
				return memberValues(
					{
						rt,
						request,
						principal: user,
						now: nowOf(rt.options),
						lock: [],
						coverage: { applied: [], dropped: [] },
						asked,
					},
					body,
				);
			},
		}),
	};
}
