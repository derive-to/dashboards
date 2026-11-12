import {
	type MeasureDef,
	type Model,
	type ResultColumn,
	resolveDimension,
	resolveMeasure,
	type WireQuery,
} from "@derive-dashboards/core";

const titleCase = (name: string) =>
	name.replaceAll(/([a-z])([A-Z])/gu, "$1 $2").replace(/^./u, (c) => c.toUpperCase());

function lastPart(id: string): string {
	return id.split(".").at(-1) ?? id;
}

function measureType(model: Model, source: string, def: MeasureDef): ResultColumn["type"] {
	if (def.kind === "count") return "int";
	if (def.kind === "percentile") return "float";
	if (def.kind === "ratio") {
		const operands = [def.numerator, def.denominator].map(
			(name) => model.sources[source]?.measures[name],
		);
		return operands.some((m) => m !== undefined && measureType(model, source, m) === "float")
			? "float"
			: "decimal";
	}
	return def.numeric === "float" ? "float" : "decimal";
}

function dimensionType(kind: string): ResultColumn["type"] {
	if (kind === "number" || kind === "boolean") return kind;
	return kind === "time" ? "time" : "string";
}

/** The columns of a query's rows: [bucket?, ...dimensions, ...measures, ...calcs], labelled from the model. */
export function columnsOf(model: Model, query: WireQuery): ResultColumn[] {
	const bucket: ResultColumn[] =
		query.time?.grain === undefined
			? []
			: [{ as: "t", label: titleCase(query.time.grain), type: "time", grain: query.time.grain }];
	const dims = (query.dimensions ?? []).map((d): ResultColumn => {
		const resolved = resolveDimension(model, query.source, d.member);
		const dim = resolved?.dimension;
		const joined = resolved?.join;
		return {
			as: d.as,
			label:
				joined === undefined ? (dim?.label ?? titleCase(lastPart(d.member))) : titleCase(joined),
			type: dimensionType(dim?.kind ?? "string"),
		};
	});
	const measures = query.measures.map((m): ResultColumn => {
		const def = resolveMeasure(model, query.source, m.measure);
		const unit =
			def !== undefined && "unit" in def && def.unit !== undefined ? { unit: def.unit } : {};
		const type = def === undefined ? "float" : measureType(model, query.source, def);
		return {
			as: m.as,
			label: m.label ?? def?.label ?? titleCase(lastPart(m.measure)),
			type,
			...unit,
		};
	});
	const calcs = (query.calc ?? []).map(
		(c): ResultColumn => ({ as: c.as, label: c.as, type: "decimal" }),
	);
	return [...bucket, ...dims, ...measures, ...calcs];
}
