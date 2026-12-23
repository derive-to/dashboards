import { didYouMean } from "../model/validate/fields";
import type { StartIssue } from "../types/options-check";
import { isKitKind, kitKinds } from "./library";
import { KindAsyncError } from "./options";
import type { WidgetKind } from "./types";

/** The kinds a server or a page knows, by name: the library's, and the host's own. */
export type Kinds = ReadonlyMap<string, WidgetKind>;

/** The library's kinds and these, by name. */
export function kindsWith(own: readonly WidgetKind[] = []): Kinds {
	const all: readonly WidgetKind[] = [...Object.values(kitKinds), ...own];
	return new Map(all.map((kind) => [kind.name, kind]));
}

/**
 * What a new widget of a kind starts as, on a dashboard with nothing on it. The host's context is
 * its own, and none is made up for it here: a kind that reads one is asked of no options at all.
 */
function startOf(kind: WidgetKind): unknown {
	try {
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- there is no context here, and a kind that reads it throws
		return kind.start({ scope: { bySource: {} }, tab: "main", context: undefined as never })
			.options;
	} catch {
		return {};
	}
}

/** Whether a kind's schema answers late, asked of the options a new one starts with. */
function answersLate(kind: WidgetKind): boolean {
	const options = startOf(kind);
	try {
		return kind.options["~standard"].validate(options) instanceof Promise;
	} catch (error) {
		// A schema with an async step may throw instead of answering late (zod does).
		return error instanceof KindAsyncError || /async|promise/iu.test(String(error));
	}
}

function kindIssue(kind: WidgetKind, before: readonly WidgetKind[]): string | undefined {
	const { name } = kind;
	if (name.trim() === "") return "A kind needs a name.";
	if (isKitKind(name))
		return `The library draws "${name}" itself. Give a kind of your own another name; to draw the library's your way, give kindView(kitKinds.${name}, …) to the provider.`;
	if (before.some((other) => other.name === name)) return `Two kinds are named "${name}".`;
	return answersLate(kind) ? new KindAsyncError(name).message : undefined;
}

/** What is wrong with a host's kinds as it registers them: a name used twice or the library's, a schema that answers late. */
export function registeredKindIssues(kinds: readonly WidgetKind[]): StartIssue[] {
	return kinds.flatMap((kind, at) => {
		const message = kindIssue(kind, kinds.slice(0, at));
		return message === undefined ? [] : [{ path: ["kinds", at], message }];
	});
}

/** The name a mistyped query name most likely meant, and the names there are. */
export function queryNameHint(kind: WidgetKind, name: string): string {
	const names = Object.keys(kind.queries);
	return names.length === 0
		? `A ${kind.name} asks for no data.`
		: `${didYouMean(name, names).trim()} Its queries are ${names.join(", ")}.`.trim();
}
