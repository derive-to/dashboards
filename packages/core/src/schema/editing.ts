import { z } from "zod";
import type { Change } from "../document/diff";
import type { CoreContract } from "../types/api";
import type { Draft, Preview, Proposal, Published, VersionEntry } from "../types/store";
import { commandBodySchema } from "./commands";
import { documentSchema } from "./document";

/** The answers of the editing endpoints: drafts, review, publish, history and proposals. */

const author = z.looseObject({
	id: z.string(),
	kind: z.enum(["user", "agent"]).exactOptional(),
	for: z.string().exactOptional(),
});

const place = z.looseObject({
	tab: z.string(),
	at: z.looseObject({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }),
});

const widgetChange = { widget: z.string(), title: z.string() };

const change = z.union([
	z.looseObject({
		kind: z.enum(["widget.added", "widget.removed"]),
		...widgetChange,
		place: place.exactOptional(),
	}),
	z.looseObject({
		kind: z.literal("widget.edited"),
		...widgetChange,
		parts: z.array(z.enum(["title", "kind", "display", "query"])).readonly(),
	}),
	z.looseObject({
		kind: z.literal("widget.moved"),
		...widgetChange,
		from: place.exactOptional(),
		to: place.exactOptional(),
	}),
	z.looseObject({
		kind: z.literal("meta"),
		title: z.looseObject({ from: z.string(), to: z.string() }).exactOptional(),
		description: z.literal(true).exactOptional(),
	}),
	z.looseObject({
		kind: z.enum(["control.added", "control.removed", "control.changed"]),
		control: z.string(),
		label: z.string(),
	}),
	z.looseObject({ kind: z.literal("lock") }),
]) satisfies z.ZodType<Change>;
const changes = z.array(change).readonly();

const draft = z.looseObject({
	dashboardId: z.string(),
	authorId: z.string(),
	generation: z.number(),
	revision: z.number(),
	baseVersion: z.number(),
	doc: documentSchema,
	changes,
	steps: z.number(),
	proposedBy: author.exactOptional(),
}) satisfies z.ZodType<Draft>;

const published = z.looseObject({
	dashboardId: z.string(),
	version: z.number(),
	replayedOn: z.number().exactOptional(),
}) satisfies z.ZodType<Published>;

const versionEntry = z.looseObject({
	version: z.number(),
	author: author.exactOptional(),
	createdAt: z.string(),
	basedOn: z.number().exactOptional(),
	restoredFrom: z.number().exactOptional(),
	proposedBy: author.exactOptional(),
}) satisfies z.ZodType<VersionEntry>;

const preview = z.looseObject({
	head: z.number(),
	base: z.number(),
	doc: documentSchema,
	changes,
	since: changes,
	refused: z
		.array(
			z.looseObject({
				commandId: z.string(),
				body: commandBodySchema,
				issue: z.looseObject({ code: z.string(), message: z.string() }),
				widget: z.looseObject({ id: z.string(), title: z.string() }).exactOptional(),
			}),
		)
		.readonly(),
	publishedBy: z.looseObject({ author: author.exactOptional(), at: z.string() }).exactOptional(),
}) satisfies z.ZodType<Preview>;

const proposal = z.looseObject({
	dashboardId: z.string(),
	title: z.string(),
	agent: author,
	baseVersion: z.number(),
	revision: z.number(),
	changes,
	updatedAt: z.string(),
}) satisfies z.ZodType<Proposal>;

type Editing =
	| "/dashboards/draft/start"
	| "/dashboards/new"
	| "/dashboards/draft/apply"
	| "/dashboards/draft/undo"
	| "/dashboards/draft/preview"
	| "/dashboards/draft/rebase"
	| "/dashboards/draft/publish"
	| "/dashboards/draft/discard"
	| "/dashboards/versions"
	| "/dashboards/version"
	| "/dashboards/restore"
	| "/dashboards/proposals"
	| "/dashboards/proposals/adopt"
	| "/dashboards/proposals/decline";

export const editingAnswers = {
	"/dashboards/draft/start": draft,
	"/dashboards/new": draft,
	"/dashboards/draft/apply": z.looseObject({ draft, acknowledged: z.array(z.string()).readonly() }),
	"/dashboards/draft/undo": z.looseObject({ draft, undone: z.array(commandBodySchema).readonly() }),
	"/dashboards/draft/preview": preview,
	"/dashboards/draft/rebase": draft,
	"/dashboards/draft/publish": published,
	"/dashboards/draft/discard": z.looseObject({ discarded: z.literal(true), removed: z.boolean() }),
	"/dashboards/versions": z.looseObject({ versions: z.array(versionEntry) }),
	"/dashboards/version": z.looseObject({ version: z.number(), document: documentSchema }),
	"/dashboards/restore": published,
	"/dashboards/proposals": z.looseObject({ proposals: z.array(proposal) }),
	"/dashboards/proposals/adopt": draft,
	"/dashboards/proposals/decline": z.looseObject({ declined: z.literal(true) }),
} satisfies { [P in Editing]: z.ZodType<CoreContract[P]["answer"]> };
