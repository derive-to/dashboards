import type { DashOptions, Doc } from "@derive-dashboards/core";
import { HttpError } from "./http";

/** A dashboard as the runtime serves it: its id, the version pinned for this request, its document. */
export type Loaded = { id: string; version: number; document: Doc };

const DEFAULT = "default:";

/** Every dashboard a tenant sees: the code-defined ones, at version 0. */
export function listDashboards(
	options: DashOptions,
): { id: string; title: string; version: number }[] {
	return (options.dashboards ?? []).map((d) => ({
		id: `${DEFAULT}${d.key}`,
		title: d.document.meta.title,
		version: 0,
	}));
}

/**
 * A dashboard by id, pinned at its current version for the rest of the request. A `version`
 * the client names is an expectation: a different current version is a 409, so a client never
 * runs tiles against a dashboard that changed under it.
 */
export function loadDashboard(options: DashOptions, id: string, expected?: number): Loaded {
	const key = id.startsWith(DEFAULT) ? id.slice(DEFAULT.length) : undefined;
	const found = (options.dashboards ?? []).find((d) => d.key === key);
	if (found === undefined) throw new HttpError(404, "NOT_FOUND", `There is no dashboard "${id}".`);
	const loaded = { id, version: 0, document: found.document };
	if (expected !== undefined && expected !== loaded.version) {
		throw new HttpError(409, "VERSION_CONFLICT", "The dashboard changed. Reload it.");
	}
	return loaded;
}
