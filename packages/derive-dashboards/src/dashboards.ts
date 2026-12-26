import {
	type DashAdapter,
	type DashboardSummary,
	type DashOptions,
	type Doc,
	type Principal,
	principalTenant,
	type Tenant,
} from "@derive-to/dashboards-core";
import { codeDocument } from "./dashboard-documents";
import { builtInId, parseDashboardId } from "./dashboard-id";
import type { Runtime } from "./execute";
import { HttpError } from "./http";
import { answersOf, onceEach, onceWhole } from "./once";
import { requestDashboardRow } from "./request-rows";
import { forHost, scopeOf } from "./scope";
import { allInStep } from "./store/mirror";
import { createReader, storedHead } from "./store/reader";
import { documentOf } from "./store/rows";

/** A dashboard as the runtime serves it: its id, the version pinned for this request, its document. */
export type Loaded = { id: string; version: number; document: Doc };

const PAGE = 500;
const MOST = 5000;

/**
 * A tenant's published dashboards, every page of them up to a bound, so access is checked on
 * all of them rather than on the first page only. The list reads rows, never documents.
 */
async function allStored(adapter: DashAdapter, tenant: Record<string, string>) {
	const reader = createReader(adapter);
	const items: DashboardSummary[] = [];
	let cursor: string | undefined;
	do {
		// oxlint-disable-next-line no-await-in-loop -- each page starts where the last ended
		const page = await reader.list({
			tenant,
			limit: PAGE,
			...(cursor === undefined ? {} : { cursor }),
		});
		items.push(...page.items);
		cursor = page.next;
	} while (cursor !== undefined && items.length < MOST);
	return items;
}

/** Each store a host gives for a request, given once. */
const stores = onceEach<DashAdapter | undefined>();

/** The store adapter for this request, when the host gave one. */
export function adapterFor(options: DashOptions, request: Request): DashAdapter | undefined {
	const { database } = options;
	return typeof database === "function"
		? stores(answersOf(request), "store", () =>
				database(request, { context: forHost(scopeOf(request).context) }),
			)
		: database;
}

/**
 * Every dashboard a tenant sees: its stored ones at their current versions, and each code-defined
 * one it has not customized, at version 0.
 */
/** A dashboard in the list, with who made it when it is stored, for `can` to read. */
type Listed = {
	id: string;
	title: string;
	description?: string;
	version: number;
	owner?: { id: string; kind: "user" | "agent" };
};

/** A description the list carries only when there is one to show. */
const described = (description: string | undefined) =>
	description === undefined || description.trim() === "" ? {} : { description };

export async function listDashboards(
	rt: Runtime,
	request: Request,
	principal: Principal,
): Promise<Listed[]> {
	const adapter = adapterFor(rt.options, request);
	const tenant = principalTenant(principal);
	if (adapter !== undefined) await allInStep(adapter, rt.options.mirror, tenant);
	const stored = adapter === undefined ? [] : await allStored(adapter, tenant);
	const customized = new Set(
		stored.flatMap((d) => (d.defaultOf === undefined ? [] : [d.defaultOf])),
	);
	const defaults = rt.dashboards
		.filter((d) => !customized.has(d.key))
		.map((d) => ({
			id: builtInId(d.key),
			title: d.document.meta.title,
			...described(d.document.meta.description),
			version: 0,
		}));
	return [
		// A customized built-in keeps the id clients know it by.
		...stored.map((d) => ({
			id: d.defaultOf === undefined ? d.id : builtInId(d.defaultOf),
			title: d.title,
			...described(d.description),
			version: d.currentVersion,
			// A built-in's copy belongs to nobody, whoever first pressed Edit.
			...(d.defaultOf === undefined ? { owner: { id: d.ownerId, kind: d.ownerKind } } : {}),
		})),
		...defaults,
	];
}

/** The host's own dashboard of that id, its document checked as a stored one is. */
async function hostedDashboard(
	rt: Runtime,
	request: Request,
	tenant: Tenant,
	{ id, widgets }: { id: string; widgets?: readonly string[] | undefined },
): Promise<{ version: number; document: Doc } | undefined> {
	const found = await rt.options.hosted?.get(id, {
		request,
		tenant,
		context: forHost(scopeOf(request).context),
		...(widgets === undefined ? {} : { widgets }),
	});
	if (found === undefined || found === null) return undefined;
	return { version: found.version, document: documentOf(found.document, `dashboard "${id}"`) };
}

/** A call reads a dashboard's document once: what it runs is what its reader was given. */
const documents = onceWhole<Promise<Loaded>>();

const find = (
	rt: Runtime,
	request: Request,
	principal: Principal,
	ref: { id: string; widgets?: readonly string[] | undefined },
): Promise<Loaded> =>
	documents(answersOf(request), { of: ref.id, part: ref.widgets !== undefined }, () =>
		read(rt, request, principal, ref),
	);

async function read(
	rt: Runtime,
	request: Request,
	principal: Principal,
	{ id, widgets }: { id: string; widgets?: readonly string[] | undefined },
): Promise<Loaded> {
	const adapter = adapterFor(rt.options, request);
	const ref = parseDashboardId(id);
	// The row the request's access check already read, then its current version.
	const tenant = principalTenant(principal);
	const stored =
		adapter === undefined
			? null
			: await storedHead(
					adapter,
					await requestDashboardRow(request, { adapter, mirror: rt.options.mirror }, tenant, ref),
					tenant,
				);
	// A built-in's copy answers only to its built-in id, never to its stored one.
	if (stored !== null && ("key" in ref || stored.defaultOf === undefined))
		return { id, version: stored.currentVersion, document: stored.doc };
	const hosted =
		"id" in ref ? await hostedDashboard(rt, request, tenant, { id: ref.id, widgets }) : undefined;
	if (hosted !== undefined) return { id, ...hosted };
	const key = "key" in ref ? ref.key : undefined;
	const code = key === undefined ? undefined : codeDocument(rt.dashboards, key);
	if (code === undefined)
		throw new HttpError(
			404,
			"NOT_FOUND",
			`There is no dashboard "${id}". A built-in one's id is "default:" and its key; /dashboards/list gives every id.`,
		);
	return { id, version: 0, document: code };
}

/**
 * A dashboard by id, pinned at its current version for the rest of the request: the tenant's
 * stored row, or for `default:<key>` the tenant's customized copy if it has one, else the
 * code-defined document at version 0. A `version` the client names is an expectation: a
 * different current version is a 409, so a client never runs tiles against a dashboard that
 * changed under it.
 */
export async function loadDashboard(
	rt: Runtime,
	request: Request,
	principal: Principal,
	ref: { id: string; version?: number; widgets?: readonly string[] },
): Promise<Loaded> {
	const loaded = await find(rt, request, principal, ref);
	const expected = ref.version;
	if (expected !== undefined && expected !== loaded.version)
		throw new HttpError(409, "VERSION_CONFLICT", "The dashboard changed. Reload it.");
	return loaded;
}
