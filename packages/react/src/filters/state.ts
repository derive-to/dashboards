import type { Control, Picks } from "@derive-to/dashboards-core";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { SetPick } from "./context";
import { changeText } from "./logic";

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

export type Undo = { text: string; picks: Picks };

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
			const text = changeText(controls, picks, next);
			setUndo(text === undefined ? null : { text, picks });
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
	const removeLast = useCallback(() => {
		const last =
			order.current.findLast((id) => picks[id] !== undefined) ?? Object.keys(picks).at(-1);
		if (last !== undefined) setPick(last, undefined);
	}, [picks, setPick]);
	const reset = () => {
		order.current = [];
		change({});
	};
	const takeBack = (u: Undo) => {
		onChange(u.picks);
		setUndo(null);
	};
	return { setPick, removeLast, reset, undo, takeBack };
}

/** The bars on the page, in the order they mounted; the keys belong to the first. */
const keyed: string[] = [];

/**
 * F opens the Filter menu and Shift+F removes the last filter, unless someone is typing. With
 * several dashboards on a page, only the first bar answers.
 */
export function useShortcuts(onOpen: () => void, onRemoveLast: () => void) {
	const id = useId();
	useEffect(() => {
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
	}, [id, onOpen, onRemoveLast]);
}

/**
 * Which filters show as chips: every set one, and the first `pinned` unset ones. A filter that
 * has shown stays, so chips never jump while someone works; the rest wait in the menu.
 */
export function useShown(controls: readonly Control[], picks: Picks, pinned: number) {
	const filters = controls.filter((c) => c.kind === "filter");
	const pinnedNow = filters
		.filter((f) => picks[f.id] === undefined)
		.slice(0, pinned)
		.map((f) => f.id);
	const [shownOnce, setShownOnce] = useState<ReadonlySet<string>>(() => new Set(pinnedNow));
	// Remembered from earlier renders (React's pattern for it): set while rendering, no effect.
	if (pinnedNow.some((id) => !shownOnce.has(id)))
		setShownOnce(new Set([...shownOnce, ...pinnedNow]));
	const visible = filters.filter(
		(c) => picks[c.id] !== undefined || shownOnce.has(c.id) || pinnedNow.includes(c.id),
	);
	return { visible, hidden: filters.length - visible.length };
}

/** Whether the picks are still the ones the page opened with from a link. */
export function useFromLink(picks: Picks): boolean {
	const [opened] = useState(() => (Object.keys(picks).length === 0 ? null : JSON.stringify(picks)));
	return opened !== null && JSON.stringify(picks) === opened;
}
