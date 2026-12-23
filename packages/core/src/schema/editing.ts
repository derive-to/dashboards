import { z } from "zod";
import type { Change } from "../document/diff";
import type { CoreContract } from "../types/api";
import type { Draft, Preview, Published, VersionEntry } from "../types/store";
import { commandBodySchema } from "./commands";
import { documentSchema } from "./document";

/** The answers of the editing endpoints: drafts, review, publish and history. */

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

const scopePart = z.enum(["filters", "dates", "timezone"]);

const change = z.union([
	z.looseObject({
		kind: z.enum(["widget.added", "widget.removed"]),
		...widgetChange,
		place: place.exactOptional(),
	}),
	z.looseObject({
		kind: z.literal("widget.edited"),
		...widgetChange,
		parts: z.array(z.enum(["title", "kind", "description", "display", "query"])).readonly(),
	}),
	z.looseObject({
		kind: z.literal("widget.moved"),
		...widgetChange,
		from: place.exactOptional(),
		to: place.exactOptional(),
		shifted: z.literal(true).exactOptional(),
	}),
	z.looseObject({
		kind: z.literal("meta"),
		title: z.looseObject({ from: z.string(), to: z.string() }).exactOptional(),
		description: z.literal(true).exactOptional(),
	}),
	z.looseObject({
		kind: z.enum(["control.added", "control.removed", "control.changed", "control.moved"]),
		control: z.string(),
		label: z.string(),
	}),
	z.looseObject({
		kind: z.enum(["tab.added", "tab.removed", "tab.renamed", "tab.moved"]),
		tab: z.string(),
		title: z.string(),
	}),
	z.looseObject({ kind: z.literal("lock") }),
	z.looseObject({ kind: z.literal("scope"), parts: z.array(scopePart).readonly() }),
	z.looseObject({ kind: z.literal("ext"), app: z.string() }),
]) satisfies z.ZodType<Change>;
const changes = z.array(change).readonly();

const draft = z.looseObject({
	dashboardId: z.string(),
	authorId: z.string(),
	generation: z.number(),
	guardedDraftWrites: z.literal(true).exactOptional(),
	revision: z.number(),
	baseVersion: z.number(),
	doc: documentSchema,
	changes,
	steps: z.number(),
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
}) satisfies z.ZodType<VersionEntry>;

const preview = z.looseObject({
	generation: z.number().exactOptional(),
	head: z.number(),
	revision: z.number(),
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
	overlaps: z
		.array(
			z.looseObject({
				commandId: z.string(),
				widget: z.looseObject({ id: z.string(), title: z.string() }),
				parts: z
					.array(z.enum(["title", "kind", "description", "display", "query", "place", "removed"]))
					.readonly(),
			}),
		)
		.readonly(),
	clashes: z
		.array(
			z.looseObject({
				at: z.array(z.string()).readonly(),
				was: z.unknown(),
				yours: z.unknown(),
				theirs: z.unknown(),
				widget: z.looseObject({ id: z.string(), title: z.string() }).exactOptional(),
			}),
		)
		.readonly()
		.exactOptional(),
	publishedBy: z.looseObject({ author: author.exactOptional(), at: z.string() }).exactOptional(),
}) satisfies z.ZodType<Preview>;

type Editing =
	| "/dashboards/draft/start"
	| "/dashboards/draft/steps"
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
	| "/dashboards/archive";

export const editingAnswers = {
	"/dashboards/draft/start": draft,
	"/dashboards/new": draft,
	"/dashboards/draft/steps": z.looseObject({
		steps: z
			.array(
				z.looseObject({
					commands: z.array(commandBodySchema).readonly(),
					by: author.exactOptional(),
				}),
			)
			.readonly(),
		published: z.number().exactOptional(),
	}),
	"/dashboards/draft/apply": z.looseObject({ draft, acknowledged: z.array(z.string()).readonly() }),
	"/dashboards/draft/undo": z.looseObject({ draft, undone: z.array(commandBodySchema).readonly() }),
	"/dashboards/draft/preview": preview,
	"/dashboards/draft/rebase": draft,
	"/dashboards/draft/publish": published,
	"/dashboards/draft/discard": z.looseObject({ discarded: z.literal(true), removed: z.boolean() }),
	"/dashboards/versions": z.looseObject({
		versions: z.array(versionEntry),
		next: z.number().exactOptional(),
	}),
	"/dashboards/version": z.looseObject({ version: z.number(), document: documentSchema }),
	"/dashboards/restore": published,
	"/dashboards/archive": z.looseObject({ archived: z.literal(true) }),
} satisfies { [P in Editing]: z.ZodType<CoreContract[P]["answer"]> };
