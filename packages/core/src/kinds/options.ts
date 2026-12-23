import type { StandardSchemaResult } from "../context/types";
import { isRecord, SHARED_OPTIONS } from "../document/display";
import type { Display } from "../document/types";
import type { IssueCode } from "../error/codes";
import type { Issue } from "../types/primitives";
import type { FrameOptions, WidgetKind } from "./types";

/**
 * A widget's saved options as its kind reads them. Always in this order: the frame's own are
 * taken out, the rest is brought up to the current shape (`upgrade`), then checked. What is saved
 * is never changed by reading it.
 */
export type ReadOptions = { ok: true; options: unknown } | { ok: false; issues: Issue[] };

/** A display parted in two: what the frame around any widget reads, and what is the kind's own. */
export function partedDisplay(display: Display | undefined): {
	frame: FrameOptions;
	own: Readonly<Record<string, unknown>>;
} {
	const entries = Object.entries(display ?? {});
	return {
		frame: Object.fromEntries(entries.filter(([name]) => SHARED_OPTIONS.includes(name))),
		own: Object.fromEntries(entries.filter(([name]) => !SHARED_OPTIONS.includes(name))),
	};
}

type Problem = NonNullable<StandardSchemaResult<unknown>["issues"]>[number];

/** Where a problem is, in the kit's form of a path. */
function pathOf(problem: Problem): (string | number)[] {
	return (problem.path ?? []).map((step) => {
		const key = typeof step === "object" ? step.key : step;
		return typeof key === "number" ? key : String(key);
	});
}

/** A kind whose schema answers later: a mistake in its definition, whoever's options it is asked of. */
export class KindAsyncError extends Error {
	constructor(kind: string) {
		super(
			`The options schema of kind "${kind}" answers with a promise. A kind's options are checked at once: take async refinements out of it.`,
		);
		this.name = "KindAsyncError";
	}
}

/** A problem in the schema's own words, after the option it is with: a schema says only what is wrong. */
const said = (kind: WidgetKind, problem: Problem) =>
	[kind.name, ...pathOf(problem)].join(".") + `: ${problem.message}`;

/** The options a kind's schema makes of a value, or each thing wrong with it, under `path`. */
function checked(
	kind: WidgetKind,
	value: unknown,
	at: { code: IssueCode; path: Issue["path"] },
): ReadOptions {
	const result = kind.options["~standard"].validate(value);
	if (result instanceof Promise) throw new KindAsyncError(kind.name);
	if (result.issues === undefined) return { ok: true, options: result.value };
	return {
		ok: false,
		issues: result.issues.map((problem) => ({
			code: at.code,
			message: said(kind, problem),
			path: [...at.path, ...pathOf(problem)],
		})),
	};
}

/** Options in their current shape, or what went wrong as the kind's own `upgrade` made them so. */
function upgraded(kind: WidgetKind, own: Readonly<Record<string, unknown>>) {
	if (kind.upgrade === undefined) return own;
	try {
		const current: unknown = kind.upgrade(own);
		if (isRecord(current)) return current;
		return `The upgrade of kind "${kind.name}" did not return an object of options.`;
	} catch (error) {
		return `The upgrade of kind "${kind.name}" failed: ${error instanceof Error ? error.message : String(error)}`;
	}
}

/** Reads a widget's options with its kind (`ReadOptions`); `path` is where its display is. */
export function readOptions(
	kind: WidgetKind,
	display: Display | undefined,
	path: Issue["path"] = [],
): ReadOptions {
	const { own } = partedDisplay(display);
	const current = upgraded(kind, own);
	if (typeof current === "string")
		return { ok: false, issues: [{ code: "KIND_OPTIONS_INVALID", message: current, path }] };
	return checked(kind, current, { code: "KIND_OPTIONS_INVALID", path });
}
