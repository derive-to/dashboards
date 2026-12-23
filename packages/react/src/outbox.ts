import {
	type Command,
	type CommandBody,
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
};
export type Outbox = readonly Batch[];

type Typed = Extract<Command, { type: "widget.update" }>;

/** The one edit of a batch that can take the next one in: a widget's own. */
function typedIn(batch: Batch | undefined): Typed | undefined {
	const [only, more] = batch?.commands ?? [];
	if (only?.type !== "widget.update" || more !== undefined) return undefined;
	return only;
}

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

function joined(before: Batch, after: Batch): Batch | undefined {
	const [a, b] = [typedIn(before), typedIn(after)];
	const alike = before.sent !== true && before.step !== undefined && before.step === after.step;
	if (!alike || a === undefined || b === undefined || a.id !== b.id) return undefined;
	// Two maps in one widget (one column's setting, and another's) are two edits.
	if (a.options?.in !== b.options?.in) return undefined;
	const options = bothOptions(a.options, b.options);
	return { ...before, commands: [{ ...a, ...b, ...options, commandId: a.commandId }] };
}

/** The outbox with a batch added: into the one before it where both are one run of typing. */
export function added(held: Outbox, batch: Batch): Outbox {
	const last = held.at(-1);
	const one = last === undefined ? undefined : joined(last, batch);
	return one === undefined ? [...held, batch] : [...held.slice(0, -1), one];
}

export const markedSent = (held: Outbox, id: string): Outbox =>
	held.map((batch) => (batch.id === id ? { ...batch, sent: true } : batch));

export const without = (held: Outbox, id: string): Outbox => held.filter((b) => b.id !== id);

/** The frame's options that change what a tile asks for. */
const ASKS = ["keepDateRange", "keepFilters"];
const asks = ({ set = {}, remove = [] }: RecordEdit = {}) =>
	ASKS.some((key) => key in set || remove.includes(key));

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
 * What `to` makes of the document, as the edits between. In a run of typing (`step`) they take the
 * place of the run's edits so far, so however long the run is, it is sent as what it came to.
 */
export function changed(
	doc: Doc,
	held: Outbox,
	to: (doc: Doc) => Doc,
	step: string | undefined,
): { before: Outbox; commands: CommandBody[] } {
	const last = held.at(-1);
	const inRun = step !== undefined && last?.step === step && last.sent !== true;
	const before = inRun ? held.slice(0, -1) : held;
	return {
		before,
		commands: commandsBetween(madeWith(doc, before), to(madeWith(doc, held))),
	};
}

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
