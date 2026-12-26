import { type Command, MAX_TILES_PER_REQUEST } from "@derive-to/dashboards-core";
import {
	commandSchema,
	drillStateSchema,
	type JsonSchema,
	jsonSchema,
	picksSchema,
	strict,
	wireQuerySchema,
	withNullOpValues,
} from "@derive-to/dashboards-core/schema";
import { z } from "zod";
import { HttpError } from "./http";

/**
 * The request bodies every endpoint checks before anything reads them, each object `strict` as
 * every schema of input is: an unknown key is refused at any depth, with the key it most likely meant.
 */

const id = z.string().min(1).max(200);
const picks = picksSchema;

/** One edit command, typed as the contract's `Command`, which the schema satisfies. */
const commands: z.ZodType<Command> = commandSchema;

/** A page of rows: after which row it starts (the `next` of the page before) and how many. */
const page = {
	after: z.string().min(1).max(4000).exactOptional(),
	limit: z.int().min(1).max(1000).exactOptional(),
};

/** A tile by reference: the dashboard, the widget, which of its queries, and the viewer's picks. */
const tileRef = {
	dashboardId: id,
	widgetId: id,
	query: z.string().max(100).exactOptional(),
	picks: picks.exactOptional(),
	/** The version the client is showing; a different current version is a 409. */
	version: z.int().min(0).exactOptional(),
	/** Run against the viewer's own open draft instead: needs `edit`. */
	draft: z.literal(true).exactOptional(),
	/** Run against what publishing the viewer's draft would make now: needs `edit`. */
	merged: z.literal(true).exactOptional(),
	/** Run against an earlier published version, to preview it: needs `edit`. */
	at: z.int().min(1).exactOptional(),
};

const draftVersion = {
	expectedGeneration: z.int().min(1).exactOptional(),
	expectedRevision: z.int().min(0),
};

/** An agent's edit goes on the draft of the person it acts for, instead of one of its own. */
const forPerson = { forPerson: z.literal(true).exactOptional() };

const tile = strict({ widgetId: id, query: z.string().max(100).exactOptional() });

/** The tiles of one request, in its two parts. */
const tileList = {
	tiles: z.array(tile).max(MAX_TILES_PER_REQUEST),
	after: z.array(tile).max(MAX_TILES_PER_REQUEST).exactOptional(),
};

const count = z.int().min(0).max(MAX_TILES_PER_REQUEST);

/** How many tiles both parts ask for together. */
const asks = (a: { tiles?: readonly unknown[]; after?: readonly unknown[] }) =>
	(a.tiles?.length ?? 0) + (a.after?.length ?? 0);

/** Whether both parts together are as many tiles as one request may ask for. */
const fitsOne = (a: Parameters<typeof asks>[0]) => asks(a) <= MAX_TILES_PER_REQUEST;

const TOO_MANY_TILES = {
	error: `One request reads at most ${String(MAX_TILES_PER_REQUEST)} tiles.`,
	path: ["after"],
};

export const bodies = {
	dashboard: strict({ dashboardId: id }),
	tile: strict(tileRef),
	tiles: strict({
		dashboardId: id,
		version: z.int().min(0).exactOptional(),
		...tileList,
		picks: picks.exactOptional(),
		draft: z.literal(true).exactOptional(),
		merged: z.literal(true).exactOptional(),
		at: z.int().min(1).exactOptional(),
	})
		.refine(fitsOne, TOO_MANY_TILES)
		.refine((a) => asks(a) > 0, { error: "Name at least one tile.", path: ["tiles"] }),
	/** A dashboard with what is asked for beside it: its tiles by name, or a tab's first ones. */
	open: strict({
		dashboardId: id,
		picks: picks.exactOptional(),
		tiles: tileList.tiles.exactOptional(),
		after: tileList.after,
		tab: strict({ id: id.exactOptional(), first: count.min(1), after: count.exactOptional() })
			.refine(({ first, after = 0 }) => first + after <= MAX_TILES_PER_REQUEST, TOO_MANY_TILES)
			.exactOptional(),
		beside: z.array(id).max(10).readonly().exactOptional(),
	})
		.refine(fitsOne, TOO_MANY_TILES)
		.refine(({ tiles, tab }) => tiles === undefined || tab === undefined, {
			error: "Name the tiles or the tab, not both.",
			path: ["tab"],
		})
		.refine(({ tiles, after }) => tiles !== undefined || after === undefined, {
			error: "Give `tiles` too: `after` is what is read once they leave room.",
			path: ["after"],
		}),
	records: strict({ ...tileRef, ...page }),
	slices: strict({
		dashboardId: id,
		version: z.int().min(0).exactOptional(),
		widgets: z.array(id).min(1).max(MAX_TILES_PER_REQUEST).readonly(),
		picks: picks.exactOptional(),
	}),
	drill: strict({
		state: drillStateSchema,
		page: strict({
			after: page.after,
			limit: z.int().min(1).max(500).exactOptional(),
		}).exactOptional(),
		summary: z.literal(false).exactOptional(),
	}),
	controlValues: strict({
		dashboardId: id,
		controlId: id,
		search: z.string().max(200).exactOptional(),
		/** Only these values: what a chosen pick shows, with its labels. */
		keys: z.array(z.string().max(500)).max(200).readonly().exactOptional(),
		limit: page.limit,
		draft: z.literal(true).exactOptional(),
	}),
	memberValues: strict({
		member: id,
		search: z.string().max(200).exactOptional(),
		/** Only these values: what a chosen pick shows, with its labels. */
		keys: z.array(z.string().max(500)).max(200).readonly().exactOptional(),
		limit: page.limit,
	}),
	query: strict({ query: wireQuerySchema }),
	queryBatch: strict({ queries: z.array(wireQuerySchema).min(1).max(50) }),
	queryRecords: strict({
		query: wireQuerySchema,
		...page,
		/** The order to page in, by the source's dimensions; the source's key breaks every tie. */
		order: z
			.array(z.tuple([z.string().min(1).max(200), z.enum(["asc", "desc"])]).readonly())
			.min(1)
			.max(4)
			.readonly()
			.exactOptional(),
	}),
	list: strict({}),
	newDashboard: strict({
		title: z.string().min(1).max(500),
		/** The client's id for this create, so a retry makes one dashboard. */
		requestId: z.string().min(1).max(200).exactOptional(),
		/** Start from a published version of another dashboard, as a copy. */
		from: strict({ dashboardId: id, version: z.int().min(1) }).exactOptional(),
	}),
	draft: strict({ dashboardId: id, ...forPerson }),
	applyDraft: strict({
		dashboardId: id,
		...draftVersion,
		...forPerson,
		commands: z.array(commands).min(1).max(100).readonly(),
	}),
	publishDraft: strict({
		dashboardId: id,
		...draftVersion,
		requestId: id,
		/** The version the review was on top of: another one published since refuses it. */
		head: z.int().min(0),
	}),
	undo: strict({
		dashboardId: id,
		...draftVersion,
		/** How many steps to take back: one unless said. */
		count: z.int().min(1).max(1000).exactOptional(),
		/** Take them back from this version, the last the caller published, as a new draft. */
		published: z.int().min(1).exactOptional(),
	}),
	rebase: strict({
		dashboardId: id,
		...draftVersion,
		head: z.int().min(0),
		drop: z.array(id).max(100).readonly().exactOptional(),
		restore: z.array(id).max(100).readonly().exactOptional(),
		/** The clashes to take the other person's value of, each by the preview's `at`. */
		theirs: z
			.array(z.array(z.string().max(500)).min(1).max(8).readonly())
			.max(500)
			.readonly()
			.exactOptional(),
	}),
	version: strict({ dashboardId: id, version: z.int().min(1) }),
	versions: strict({ dashboardId: id, before: z.int().min(1).exactOptional() }),
	restore: strict({
		dashboardId: id,
		version: z.number().int().min(1),
		requestId: z.string().min(1).max(200),
	}),
	discardDraft: strict({ dashboardId: id, ...draftVersion }),
	archive: strict({ dashboardId: id }),
};

/** Every endpoint that takes a body, by path, and the body it takes; a test holds it complete. */
const BODIES_BY_PATH = {
	"/dashboards/get": bodies.dashboard,
	"/dashboards/tile": bodies.tile,
	"/dashboards/tiles": bodies.tiles,
	"/dashboards/open": bodies.open,
	"/dashboards/records": bodies.records,
	"/dashboards/slices": bodies.slices,
	"/dashboards/drill": bodies.drill,
	"/query/drill": bodies.drill,
	"/dashboards/control-values": bodies.controlValues,
	"/dashboards/new": bodies.newDashboard,
	"/dashboards/draft/start": bodies.draft,
	"/dashboards/draft/steps": bodies.draft,
	"/dashboards/draft/apply": bodies.applyDraft,
	"/dashboards/draft/undo": bodies.undo,
	"/dashboards/draft/preview": bodies.dashboard,
	"/dashboards/draft/rebase": bodies.rebase,
	"/dashboards/draft/publish": bodies.publishDraft,
	"/dashboards/draft/discard": bodies.discardDraft,
	"/dashboards/versions": bodies.versions,
	"/dashboards/version": bodies.version,
	"/dashboards/restore": bodies.restore,
	"/dashboards/archive": bodies.archive,
	"/query/run": bodies.query,
	"/query/validate": bodies.query,
	"/query/batch": bodies.queryBatch,
	"/query/records": bodies.queryRecords,
	"/meta/values": bodies.memberValues,
} as const;

/** Each endpoint's body as JSON Schema, from the same schemas the endpoints check with. */
export function bodySchemas(): Record<string, JsonSchema> {
	return Object.fromEntries(
		Object.entries(BODIES_BY_PATH).map(([path, schema]): [string, JsonSchema] => [
			path,
			jsonSchema(schema),
		]),
	);
}

/** Each problem with a body, as one line a person can act on: where it is, and what is wrong. */
function described(error: z.ZodError): string {
	return error.issues
		.map((issue) => {
			const where = issue.path.map(String).join(".");
			const message = /[.!?]$/u.test(issue.message) ? issue.message : `${issue.message}.`;
			return where === "" ? message : `${where}: ${message}`;
		})
		.join(" ");
}

/**
 * Checks a body against its schema; a body it does not accept is a 400 that says where and why.
 * A free query's body is refused as `QUERY_INVALID`, any other as `BODY_INVALID`.
 */
export function parseWith<T>(
	schema: z.ZodType<T>,
	input: unknown,
	code: "BODY_INVALID" | "QUERY_INVALID" = "BODY_INVALID",
): T {
	const parsed = schema.safeParse(withNullOpValues(input));
	if (!parsed.success) throw new HttpError(400, code, described(parsed.error));
	return parsed.data;
}
