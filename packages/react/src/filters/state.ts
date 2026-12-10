import type { Control, Picks } from "@derive-to/dashboards-core";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { type SetPick, useBar } from "./context";
import { removedOf } from "./logic";

const NARROW = "(max-width: 640px)";
const UNDO_MS = 8000;

/** Whether the bar is on a phone-sized screen, where it becomes one row and a sheet. */
export function useNarrow(): boolean {
	const [narrow, setNarrow] = useState(() => globalThis.matchMedia?.(NARROW).matches ?? false);
	useEffect(() => {
		const media = globalThis.matchMedia?.(NARROW);
		if (media === undefined) return;
		const on = () => {
			setNarrow(media.matches);
		};
		media.addEventListener("change", on);
		return () => {
			media.removeEventListener("change", on);
		};
	}, []);
	return narrow;
}

/** A removal that Undo can take back: what it removed, and the picks before it. */
export type Undo = { labels: string[]; cleared: boolean; picks: Picks };

/**
 * The picks of the bar's own controls, or of everything else (a host's own, such as a filter
 * for each source): the bar resets, undoes and calls "from a link" only its own.
 */
export function picksOf(controls: readonly Control[], picks: Picks, whose: "bar" | "host"): Picks {
	const own = (id: string) => controls.some((c) => c.id === id);
	return Object.fromEntries(Object.entries(picks).filter(([id]) => own(id) === (whose === "bar")));
}

/**
 * The bar's picks: set one, reset all, remove the one set last, and undo a removal for a few
 * seconds. Every change goes to the host through `onChange`.
 */
/** The Undo line's state: it clears itself after a few seconds. */
function useUndo() {
	const [undo, setUndo] = useState<Undo | null>(null);
	useEffect(() => {
		if (undo === null) return;
		const t = setTimeout(() => {
			setUndo(null);
		}, UNDO_MS);
		return () => {
			clearTimeout(t);
		};
	}, [undo]);
	return [undo, setUndo] as const;
}

export function useBarPicks(
	controls: readonly Control[],
	picks: Picks,
	onChange: (p: Picks) => void,
) {
	const [undo, setUndo] = useUndo();
	const order = useRef<string[]>([]);
	const change = useCallback(
		(next: Picks) => {
			const removed = removedOf(controls, picks, next);
			setUndo(removed === undefined ? null : { ...removed, picks });
			onChange(next);
		},
		[controls, picks, onChange, setUndo],
	);
	const setPick: SetPick = useCallback(
		(id, pick) => {
			const next: Picks = { ...picks };
			if (pick === undefined) delete next[id];
			else next[id] = pick;
			order.current = [
				...order.current.filter((x) => x !== id),
				...(pick === undefined ? [] : [id]),
			];
			change(next);
		},
		[picks, change],
	);
	// The bar's own controls: a pick of a control it does not draw (a host's) is never its to clear.
	const removeLast = useCallback(() => {
		const own = (id: string) => controls.some((c) => c.id === id);
		const last =
			order.current.findLast((id) => picks[id] !== undefined && own(id)) ??
			Object.keys(picks).findLast((id) => own(id));
		if (last !== undefined) setPick(last, undefined);
	}, [picks, setPick, controls]);
	const reset = () => {
		order.current = [];
		change(picksOf(controls, picks, "host"));
	};
	// Undo puts back the bar's own picks as they were, and keeps a host's as they are now.
	const takeBack = (u: Undo) => {
		onChange({ ...picksOf(controls, picks, "host"), ...picksOf(controls, u.picks, "bar") });
		setUndo(null);
	};
	return { setPick, removeLast, reset, undo, takeBack };
}

/** The bars on the page, in the order they mounted; the keys belong to the first. */
const keyed: string[] = [];

/**
 * F opens the Filter menu and Shift+F removes the last filter, unless someone is typing. With
 * several dashboards on a page, only the first bar answers. A host that keeps the keys for its
 * own page turns them off (`shortcuts: false`), and the bar listens for none.
 */
export function useShortcuts(onOpen: () => void, onRemoveLast: () => void) {
	const id = useId();
	const on = useBar().options.shortcuts !== false;
	useEffect(() => {
		if (!on) return;
		keyed.push(id);
		const onKey = (e: KeyboardEvent) => {
			const typing =
				e.target instanceof Element &&
				e.target.closest("input, textarea, select, [contenteditable], [role=dialog]") !== null;
			if (typing || keyed[0] !== id) return;
			if (e.metaKey || e.ctrlKey || e.altKey || e.key.toLowerCase() !== "f") return;
			e.preventDefault();
			if (e.shiftKey) onRemoveLast();
			else onOpen();
		};
		globalThis.addEventListener("keydown", onKey);
		return () => {
			keyed.splice(keyed.indexOf(id), 1);
			globalThis.removeEventListener("keydown", onKey);
		};
	}, [id, on, onOpen, onRemoveLast]);
}

/**
 * Which filters show as chips: the first `pinned` in the order the dashboard declares them, and
 * any filter set during this visit, which stays after it is cleared so chips never jump. The rest
 * wait in the Filter menu.
 */
export function useShown(controls: readonly Control[], picks: Picks, pinned: number) {
	const filters = controls.filter((c) => c.kind === "filter");
	const setNow = filters.filter((f) => picks[f.id] !== undefined).map((f) => f.id);
	const [used, setUsed] = useState<ReadonlySet<string>>(() => new Set(setNow));
	// Remembered from earlier renders (React's pattern for it): set while rendering, no effect.
	if (setNow.some((id) => !used.has(id))) setUsed(new Set([...used, ...setNow]));
	const visible = filters.filter(
		(c, i) => i < pinned || used.has(c.id) || picks[c.id] !== undefined,
	);
	return { visible, hidden: filters.length - visible.length };
}

/** Whether the picks are still the ones the page opened with from a link. */
export function useFromLink(picks: Picks): boolean {
	const [opened] = useState(() => (Object.keys(picks).length === 0 ? null : JSON.stringify(picks)));
	return opened !== null && JSON.stringify(picks) === opened;
}
