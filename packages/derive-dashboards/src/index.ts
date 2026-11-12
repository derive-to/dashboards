import {
	BASE_ERROR_CODES,
	type CodeDashboard,
	type Dash,
	type DashOptions,
	type DashPlugin,
	type SourceName,
	type UniqueIds,
} from "@derive-dashboards/core";
import { loadDocument } from "@derive-dashboards/core/schema";
import { createCache } from "./cache";
import { createHandler } from "./handler";

/**
 * Code-defined dashboards are checked when the handler is made, not when a viewer opens one: an
 * invalid document stops the server with every problem named, and a layout is repaired once.
 */
function checkedDashboards(options: DashOptions): CodeDashboard[] {
	return (options.dashboards ?? []).map((d) => {
		const loaded = loadDocument(d.document);
		if (!loaded.ok) {
			const problems = loaded.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
			throw new Error(`The dashboard "${d.key}" is not a valid document: ${problems}`);
		}
		return { key: d.key, document: loaded.doc };
	});
}

/** Every connection the model's sources read has a source, or the server does not start. */
function checkConnections(options: DashOptions): void {
	const missing = [...new Set(Object.values(options.model.sources).map((s) => s.in))].filter(
		(id) => !Object.hasOwn(options.sources, id),
	);
	if (missing.length > 0)
		throw new Error(
			`The model reads ${missing.map((m) => `"${m}"`).join(", ")}, which \`sources\` does not have. Add each as a key of \`sources\`.`,
		);
}

/** Two plugins with one id would answer each other's paths: refuse to start. */
function checkPluginIds(options: DashOptions): void {
	const ids = (options.plugins ?? []).map((p) => p.id);
	const twice = ids.find((id, i) => ids.indexOf(id) !== i);
	if (twice !== undefined) throw new Error(`Two plugins have the id "${twice}".`);
}

/**
 * Embedded dashboards for your product. Pass the model, how to read the viewer, who may see
 * what, and the connections the model reads; mount the returned handler. Everything it
 * returns is typed from the options: `$Infer.Member` and `$Infer.Query` from the model,
 * `api` and `$ERROR_CODES` from the plugins.
 */
export function deriveDashboards<const O extends DashOptions>(
	options: O & { plugins?: UniqueIds<O["plugins"]> },
): Dash<O> {
	checkConnections(options);
	checkPluginIds(options);
	const checked = { ...options, dashboards: checkedDashboards(options) };
	const rt = { options: checked, cache: createCache(checked) };
	const plugins: readonly DashPlugin[] = options.plugins ?? [];
	const invalidate = async (a: {
		tenant: Record<string, string>;
		sources?: readonly SourceName[];
	}) => {
		await rt.cache?.invalidate(a.tenant, a.sources);
	};
	const endpoints = Object.fromEntries(plugins.map((p) => [p.id, p.endpoints ?? {}]));
	const codes: Record<string, unknown> = { ...BASE_ERROR_CODES };
	for (const p of plugins) Object.assign(codes, p.$ERROR_CODES);
	// Built from the same plugin tuple the types read; `$Infer` carries types only.
	/* oxlint-disable typescript/no-unsafe-type-assertion */
	return {
		handler: createHandler(rt),
		api: { cache: { invalidate }, ...endpoints } as Dash<O>["api"],
		$ERROR_CODES: codes as Dash<O>["$ERROR_CODES"],
		$Infer: {} as Dash<O>["$Infer"],
		options,
	};
	/* oxlint-enable typescript/no-unsafe-type-assertion */
}

export { memoryStorage } from "./cache";
export { HttpError } from "./http";
export { type PostgresSourceOptions, postgresSource, type RunSql } from "./postgres-source";
export { type PostgresStoreOptions, postgresStore, type RunRows } from "./postgres-store";
export { MigrationChecksumError, type MigrationReport, migrate } from "./store/migrate";
