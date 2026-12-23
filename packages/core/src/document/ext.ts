import { isRecord } from "./display";
import { type Outcome, ok } from "./outcome";
import { editRecord } from "./record-edit";
import type { CommandBody, Doc, WidgetId } from "./types";

type ExtCommand = Extract<CommandBody, { type: `ext.${string}` }>;

/** A document with its apps' data replaced; no `ext` at all once no app keeps any. */
function withExt(doc: Doc, ext: NonNullable<Doc["ext"]>): Doc {
	const { ext: _was, ...rest } = doc;
	return Object.keys(ext).length === 0 ? rest : { ...rest, ext };
}

/** Applies one command to an app's own data on the document. */
export function reduceExt(doc: Doc, c: ExtCommand): Outcome {
	const ext = doc.ext ?? {};
	if (c.type === "ext.remove")
		return ok(withExt(doc, Object.fromEntries(Object.entries(ext).filter(([k]) => k !== c.app))));
	const slice = Object.hasOwn(ext, c.app) ? ext[c.app] : undefined;
	const edited = { ...editRecord({ ...slice }, c.edit), v: c.v };
	return ok(withExt(doc, { ...ext, [c.app]: { ...edited, ...aboutWidgets(doc, edited) } }));
}

/** What an app keeps about widgets, for those there are: a widget removed meanwhile takes what is said of it along. */
function aboutWidgets(doc: Doc, slice: object): { widgets?: Record<string, unknown> } {
	const widgets: unknown = Reflect.get(slice, "widgets");
	if (!isRecord(widgets)) return {};
	const kept = Object.entries(widgets).filter(([id]) => Object.hasOwn(doc.widgets, id));
	return { widgets: Object.fromEntries(kept) };
}

/** What an app keeps about one widget on this document, by the app's key: what a copy of it takes along. */
export function extOfWidget(doc: Doc, id: WidgetId): { app: string; v: number; value: unknown }[] {
	return Object.entries(doc.ext ?? {}).flatMap(([app, slice]) => {
		const widgets: unknown = Reflect.get(slice, "widgets");
		return isRecord(widgets) && Object.hasOwn(widgets, id)
			? [{ app, v: slice.v, value: widgets[id] }]
			: [];
	});
}

/** The document without what each app keeps about these widgets: it goes when they do. */
export function withoutWidgets(doc: Doc, gone: readonly WidgetId[]): Doc {
	if (!gone.some((id) => extOfWidget(doc, id).length > 0)) return doc;
	const ext: NonNullable<Doc["ext"]> = {};
	for (const [app, slice] of Object.entries(doc.ext ?? {})) {
		const widgets: unknown = Reflect.get(slice, "widgets");
		ext[app] = isRecord(widgets)
			? { ...slice, ...editRecord({ ...slice }, { in: "widgets", remove: gone }) }
			: slice;
	}
	return { ...doc, ext };
}

/** Each app's data on a document without what it keeps about these widgets. */
export function extBeside(doc: Doc, said: readonly WidgetId[]): Record<string, object> {
	const slices = Object.entries(withoutWidgets(doc, said).ext ?? {});
	return Object.fromEntries(
		slices.map(([app, slice]) => {
			const { widgets, ...rest }: { v: number; widgets?: unknown } = slice;
			const holds = isRecord(widgets) && Object.keys(widgets).length > 0;
			return [app, holds ? { ...rest, widgets } : rest];
		}),
	);
}
