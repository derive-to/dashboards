import type { DashOptions, MemberMeta } from "@derive-dashboards/core";

type Member = { id: string; label: string };

const visible = (meta: MemberMeta) => meta.hidden !== true && meta.sensitive !== true;
const labelOf = (name: string, meta: MemberMeta) => meta.label ?? name;

/** What a signed-in viewer may see of the model: member ids and labels, never tables or columns. */
export function metaFor(options: DashOptions) {
	const sources = Object.entries(options.model.sources).map(([name, source]) => ({
		name,
		measures: Object.entries(source.measures)
			.filter(([, m]) => visible(m))
			.map(([id, m]): Member => ({ id: `${name}.${id}`, label: labelOf(id, m) })),
		dimensions: Object.entries(source.dimensions)
			.filter(([, d]) => visible(d))
			.map(([id, d]): Member => ({ id: `${name}.${id}`, label: labelOf(id, d) })),
	}));
	const dashboards = (options.dashboards ?? []).map((d) => ({
		id: `default:${d.key}`,
		title: d.document.meta.title,
	}));
	return { sources, dashboards };
}
