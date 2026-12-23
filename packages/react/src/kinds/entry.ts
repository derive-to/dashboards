import {
	type CommandBody,
	isRecord,
	type RecordEdit,
	recordEdits,
} from "@derive-to/dashboards-core";
import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import type { DraftEditor } from "../draft";
import { useStable } from "../stable";
import type { Update } from "./types";

// Which tile the person is in. A dashboard has one at a time: entering another leaves it. What
// is typed there is one step to undo for as long as they stay.

type UpdateWidget = (id: string, ...change: Parameters<Update<Record<string, unknown>>>) => void;

/** What a tile calls to be entered, left and changed: the same functions for the board's life. */
export type EntryCalls = {
	enter: (id: string) => void;
	/** Leaves the tile, what was typed sent. */
	leave: () => void;
	update: UpdateWidget;
	/** Names the tile. Typing it is one step to undo for as long as the person stays. */
	retitle: (id: string, title: string) => void;
};

type Options = Readonly<Record<string, unknown>>;

/**
 * An option that is a map (a table's columns, by name) as its entries that change, so two people
 * who each change one keep both; undefined for an option that is one value.
 */
function mapEdits(key: string, was: unknown, is: unknown): RecordEdit[] | undefined {
	const before = was === undefined ? {} : was;
	if (!isRecord(before) || !isRecord(is)) return undefined;
	const empty = was === undefined && Object.keys(is).length === 0;
	return empty ? undefined : recordEdits({ [key]: before }, { [key]: is });
}

/** The edits a change of a widget's options makes, of the options as they are; none where nothing changes. */
function optionsEdits(now: Options, set: Options, remove: readonly string[]): RecordEdit[] {
	const said = Object.entries(set).filter((entry) => entry[1] !== undefined);
	const maps = said.map(([key, value]) => ({ key, edits: mapEdits(key, now[key], value) }));
	const inside = maps.flatMap(({ edits }) => edits ?? []);
	const whole = said.filter((_, i) => maps[i]?.edits === undefined);
	if (whole.length === 0 && remove.length === 0) return inside;
	const edit: RecordEdit = {
		...(whole.length === 0 ? {} : { set: Object.fromEntries(whole) }),
		...(remove.length === 0 ? {} : { remove }),
	};
	return [edit, ...inside];
}

/** The tile being edited, while there is a draft, and what enters, leaves and changes one. */
export function useEntry(edit: DraftEditor): { active: string | undefined; calls: EntryCalls } {
	const [entered, setEntered] = useState<string>();
	const open = edit.draft !== undefined;
	if (!open && entered !== undefined) setEntered(undefined);
	// A run ends when the person leaves the tile, so the next one's typing is a step of its own.
	const run = useRef("");
	const enter = useStable((id: string) => {
		if (id === entered) return;
		void edit.flush();
		run.current = crypto.randomUUID();
		setEntered(id);
	});
	const leave = useStable(() => {
		void edit.flush();
		run.current = crypto.randomUUID();
		setEntered(undefined);
	});
	const update = useStable<Parameters<UpdateWidget>, void>((id, set, how) => {
		const now = edit.draft?.doc.widgets[id]?.display ?? {};
		const edits = optionsEdits(now, set, how?.remove ?? []);
		if (edits.length === 0) return;
		const step = how?.step === undefined ? undefined : `${how.step}:${run.current}`;
		const changes = edits.map(
			(options): CommandBody => ({
				type: "widget.update",
				id,
				options,
				...(step === undefined ? {} : { step }),
			}),
		);
		if (step === undefined) void edit.apply(changes);
		else edit.type(changes, step);
	});
	const retitle = useStable((id: string, title: string) => {
		if (edit.draft?.doc.widgets[id]?.title === title) return;
		const step = `title:${run.current}`;
		edit.type([{ type: "widget.update", id, title, step }], step);
	});
	const calls = useMemo(() => ({ enter, leave, update, retitle }), [enter, leave, update, retitle]);
	return { active: open ? entered : undefined, calls };
}

/** What a press in a tile is for, when it is not to enter it. */
const ITS_OWN = "a, button, input, textarea, select, [role=button], [contenteditable]";

const FIELDS = 'textarea, input, [contenteditable="true"]';

/**
 * How a tile's cell is entered and left by hand: a press on what it shows enters it where it is
 * edited in place; a press or focus anywhere else, or Escape, leaves it. A menu the tile opens
 * elsewhere in the page is still inside it, as React sees it.
 */
export function useEnteredCell(a: {
	id: string;
	cell: RefObject<HTMLElement | null>;
	active: boolean;
	/** Edited in the tile itself, on a dashboard being edited. */
	inPlace: boolean;
	calls: EntryCalls;
}) {
	const { cell, active, calls, id } = a;
	// By event, not one flag: a menu that opens on a press moves focus before the press is over.
	const inside = useRef(new WeakSet<Event>());
	useEffect(() => {
		if (!active) return;
		const body = cell.current?.querySelector(".dd-tile-body");
		// The tile may have put focus where it wants it already.
		if (body?.contains(document.activeElement) === false)
			body.querySelector<HTMLElement>(FIELDS)?.focus();
		const elsewhere = (event: Event) => {
			if (!inside.current.has(event)) calls.leave();
		};
		const events = ["pointerdown", "focusin"] as const;
		for (const name of events) document.addEventListener(name, elsewhere);
		return () => {
			for (const name of events) document.removeEventListener(name, elsewhere);
		};
	}, [active, calls, cell]);
	const mark = (event: { nativeEvent: Event }) => {
		inside.current.add(event.nativeEvent);
	};
	if (!active && !a.inPlace) return {};
	return {
		onPointerDownCapture: mark,
		onFocusCapture: mark,
		onClick: (event: { target: EventTarget }) => {
			const at = event.target instanceof Element ? event.target : null;
			if (
				active ||
				at === null ||
				at.closest(".dd-tile-body") === null ||
				at.closest(ITS_OWN) !== null
			)
				return;
			calls.enter(id);
		},
		onKeyDown: (event: {
			key: string;
			defaultPrevented: boolean;
			preventDefault: () => void;
			stopPropagation: () => void;
		}) => {
			if (!active || event.key !== "Escape" || event.defaultPrevented) return;
			// This Escape leaves the tile, and nothing around it.
			event.preventDefault();
			event.stopPropagation();
			calls.leave();
			cell.current?.querySelector<HTMLElement>(".dd-tile-edit")?.focus();
		},
	};
}
