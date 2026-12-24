import {
	ASKING_OPTIONS,
	type Command,
	clashesOf,
	commandsBetween,
	type Doc,
	type RecordEdit,
	reduce,
	reduceAll,
} from "@derive-to/dashboards-core";

// The edits a person made that the server has not said it has: kept in order, each under the id
// it was made with, until it does. The dashboard is drawn with them at once, a lost connection
// keeps them, and sending one twice counts once. Nothing here sends or stores: `draft.ts` does.

/** Edits made as one, sent as one. */
export type Batch = {
	id: string;
	commands: readonly Command[];
	/** Batches of one name made one after another become one while they wait: a run of typing. */
	step?: string;
	/** On its way, or its answer never came: it is sent again as it is, so nothing joins it. */
	sent?: true;
	/** Refused for an edit made elsewhere of the same thing: only its maker's answer sends it. */
	asked?: true;
};
export type Outbox = readonly Batch[];

/** Two edits of one record, the later over the earlier. */
function over(before: RecordEdit = {}, after: RecordEdit = {}): RecordEdit {
	const gone = new Set(after.remove);
	const put = new Set(Object.keys(after.set ?? {}));
	const kept = Object.entries(before.set ?? {}).filter(([key]) => !gone.has(key));
	const set = { ...Object.fromEntries(kept), ...after.set };
	const remove = [...new Set([...(before.remove ?? []), ...gone])].filter((key) => !put.has(key));
	return {
		...(Object.keys(set).length === 0 ? {} : { set }),
		...(remove.length === 0 ? {} : { remove }),
	};
}

/** Two edits of one place of a widget's options as one, where either has any. */
function bothOptions(before: RecordEdit | undefined, after: RecordEdit | undefined) {
	if (before === undefined && after === undefined) return {};
	const place = before?.in ?? after?.in;
	return { options: { ...(place === undefined ? {} : { in: place }), ...over(before, after) } };
}

type Edit<Type extends Command["type"]> = Extract<Command, { type: Type }>;

/** Two edits of one app's data on the document. */
function bothExt(a: Edit<"ext.set">, b: Edit<"ext.set">): Command | undefined {
	const { in: place } = b.edit;
	if (a.app !== b.app || a.edit.in !== place) return undefined;
	const edit = { ...(place === undefined ? {} : { in: place }), ...over(a.edit, b.edit) };
	return { ...b, edit, commandId: a.commandId };
}

/** Two edits of one widget. Two maps in it (one column's setting, and another's) are two edits. */
function bothWidget(a: Edit<"widget.update">, b: Edit<"widget.update">): Command | undefined {
	if (a.id !== b.id || a.options?.in !== b.options?.in) return undefined;
	return { ...a, ...b, ...bothOptions(a.options, b.options), commandId: a.commandId };
}

/** Two edits of one thing as one, the later over the earlier; none where they are of two things. */
function overlaid(a: Command | undefined, b: Command): Command | undefined {
	if (a?.type === "meta.set" && b.type === "meta.set")
		return { ...a, ...b, commandId: a.commandId };
	if (a?.type === "ext.set" && b.type === "ext.set") return bothExt(a, b);
	if (a?.type === "widget.update" && b.type === "widget.update") return bothWidget(a, b);
	return undefined;
}

/** The most edits one request may carry. */
const BATCH_MOST = 100;

/** Two batches of one run as one: what the run did last is done over where it is done again, else added to. */
function joined(before: Batch, after: Batch): Batch | undefined {
	if (before.sent === true || before.step === undefined || before.step !== after.step)
		return undefined;
	const from = before.commands.length - after.commands.length;
	const again = after.commands.flatMap((c, i) => overlaid(before.commands[from + i], c) ?? []);
	const commands =
		again.length === after.commands.length
			? [...before.commands.slice(0, from), ...again]
			: [...before.commands, ...after.commands];
	return commands.length > BATCH_MOST ? undefined : { ...before, commands };
}

/** The outbox with a batch added: into the one before it where both are one run of typing. */
export function added(held: Outbox, batch: Batch): Outbox {
	const last = held.at(-1);
	const one = last === undefined ? undefined : joined(last, batch);
	return one === undefined ? [...held, batch] : [...held.slice(0, -1), one];
}

export const marked = (held: Outbox, id: string, as: "sent" | "asked"): Outbox =>
	held.map((batch) => (batch.id === id ? { ...batch, [as]: true } : batch));

export const without = (held: Outbox, id: string): Outbox => held.filter((b) => b.id !== id);

const asks = ({ set = {}, remove = [] }: RecordEdit = {}) =>
	ASKING_OPTIONS.some((key) => key in set || remove.includes(key));

/**
 * Whether an edit can be drawn before the server has it: it changes how something looks or is
 * called, and no tile's numbers, which are read of the draft the server has.
 */
function drawnAtOnce(command: Command): boolean {
	if (command.type === "widget.update")
		return command.kind === undefined && command.display === undefined && !asks(command.options);
	return ["meta.set", "tab.update", "tab.move", "tab.arrange", "widget.move"].includes(
		command.type,
	);
}

/** The document with these edits. One refused here waits for the server's word. */
const having = (doc: Doc, waiting: readonly Command[]) =>
	waiting.reduce((shown, command) => {
		const next = reduce(shown, command);
		return next.ok ? next.doc : shown;
	}, doc);

/** The document as its editor sees it: with the edits that wait. */
export const shownWith = (doc: Doc, held: Outbox): Doc =>
	having(
		doc,
		held.flatMap((batch) => batch.commands.filter((c) => drawnAtOnce(c))),
	);

/** The document with every edit that waits, those no tile is drawn with yet too: what the next edit starts from. */
export const madeWith = (doc: Doc, held: Outbox): Doc =>
	having(
		doc,
		held.flatMap((batch) => batch.commands),
	);

/**
 * Whether edits made on `was` still say what their maker meant on the draft as it is now: they
 * apply, change nothing that was changed there meanwhile, and there do no more than they did
 * where they were made (a removal of what was not there would take what is). Sent again only
 * then; the maker is asked otherwise.
 */
export function stillMeant(commands: readonly Command[], was: Doc, now: Doc): boolean {
	const mine = reduceAll(was, commands);
	const sent = reduceAll(now, commands);
	if (!mine.ok || !sent.ok || clashesOf(was, mine.doc, now).length > 0) return false;
	const meant = reduceAll(now, commandsBetween(was, mine.doc));
	return meant.ok && commandsBetween(meant.doc, sent.doc).length === 0;
}
