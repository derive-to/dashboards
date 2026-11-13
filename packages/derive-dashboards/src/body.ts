import type { Command } from "@derive-dashboards/core";
import { commandSchema, picksSchema, wireQuerySchema } from "@derive-dashboards/core/schema";
import { z } from "zod";
import { HttpError } from "./http";

/** The request bodies every endpoint checks before anything reads them. Unknown keys are refused. */

const id = z.string().min(1).max(200);
const picks = picksSchema;

/** One edit command, typed as the contract's `Command`, which the schema satisfies. */
const commands: z.ZodType<Command> = commandSchema;

/** A page of rows: where to start and how many. */
const page = {
	offset: z.int().min(0).max(1_000_000).exactOptional(),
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

export const bodies = {
	dashboard: z.strictObject({ dashboardId: id }),
	tile: z.strictObject(tileRef),
	tiles: z.strictObject({
		dashboardId: id,
		version: z.int().min(0).exactOptional(),
		tiles: z
			.array(z.strictObject({ widgetId: id, query: z.string().max(100).exactOptional() }))
			.min(1)
			.max(50),
		picks: picks.exactOptional(),
		draft: z.literal(true).exactOptional(),
		merged: z.literal(true).exactOptional(),
		at: z.int().min(1).exactOptional(),
	}),
	records: z.strictObject({ ...tileRef, ...page }),
	controlValues: z.strictObject({
		dashboardId: id,
		controlId: id,
		search: z.string().max(200).exactOptional(),
		limit: page.limit,
		draft: z.literal(true).exactOptional(),
	}),
	memberValues: z.strictObject({
		member: id,
		search: z.string().max(200).exactOptional(),
		limit: page.limit,
	}),
	query: z.strictObject({ query: wireQuerySchema }),
	queryBatch: z.strictObject({ queries: z.array(wireQuerySchema).min(1).max(50) }),
	queryRecords: z.strictObject({ query: wireQuerySchema, ...page }),
	list: z.strictObject({}),
	newDashboard: z.strictObject({
		title: z.string().min(1).max(500),
		/** The client's id for this create, so a retry makes one dashboard. */
		requestId: z.string().min(1).max(200).exactOptional(),
		/** Start from a published version of another dashboard, as a copy. */
		from: z.strictObject({ dashboardId: id, version: z.int().min(1) }).exactOptional(),
	}),
	applyDraft: z.strictObject({
		dashboardId: id,
		expectedRevision: z.int().min(0),
		commands: z.array(commands).min(1).max(100).readonly(),
	}),
	publishDraft: z.strictObject({
		dashboardId: id,
		expectedRevision: z.int().min(0),
		requestId: id,
		/** The version the review was on top of: another one published since refuses it. */
		head: z.int().min(0),
	}),
	undo: z.strictObject({ dashboardId: id, expectedRevision: z.int().min(0) }),
	rebase: z.strictObject({
		dashboardId: id,
		expectedRevision: z.int().min(0),
		head: z.int().min(0),
		drop: z.array(id).max(100).readonly().exactOptional(),
		restore: z.array(id).max(100).readonly().exactOptional(),
	}),
	version: z.strictObject({ dashboardId: id, version: z.int().min(1) }),
	versions: z.strictObject({ dashboardId: id }),
	restore: z.strictObject({
		dashboardId: id,
		version: z.number().int().min(1),
		requestId: z.string().min(1).max(200),
	}),
	discardDraft: z.strictObject({ dashboardId: id, expectedRevision: z.int().min(0) }),
};

/** Each problem with a body, as one line a person can act on: where it is, and what is wrong. */
function described(error: z.ZodError): string {
	return error.issues
		.map((issue) => {
			const where = issue.path.map(String).join(".");
			return where === "" ? issue.message : `${where}: ${issue.message}`;
		})
		.join("; ");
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
	const parsed = schema.safeParse(input);
	if (!parsed.success) throw new HttpError(400, code, described(parsed.error));
	return parsed.data;
}
