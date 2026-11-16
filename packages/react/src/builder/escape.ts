import { type RefObject, useEffect, useRef } from "react";

/** Whether a key went to a field the person is typing in, where Escape is theirs. */
const isTyping = (event: KeyboardEvent) =>
	event.target instanceof HTMLElement &&
	event.target.closest("input, textarea, select, [contenteditable]") !== null;

/** The builder a person last worked in: an Escape sent to the page (no focus) is its. */
let active: HTMLElement | null = null;

/** Whether this Escape is this builder's: sent inside it, or to the page while it is the active one. */
function owns(root: HTMLElement, event: KeyboardEvent): boolean {
	const at = event.target instanceof Element ? event.target : null;
	if (at !== null && at !== document.body) return root.contains(at);
	return active === root;
}

/** Marks a builder active when it mounts and whenever focus or a press goes into it. */
function useActive(ref: RefObject<HTMLDivElement | null>) {
	useEffect(() => {
		const root = ref.current;
		if (root === null) return;
		active = root;
		const mark = () => {
			active = root;
		};
		root.addEventListener("focusin", mark);
		root.addEventListener("pointerdown", mark);
		return () => {
			root.removeEventListener("focusin", mark);
			root.removeEventListener("pointerdown", mark);
			if (active === root) active = null;
		};
	}, [ref]);
}

/**
 * Escape leaves an untouched builder as Cancel does, unless a picker already took it. With
 * unsaved work it never throws it away: outside a field it moves focus to this builder's Cancel,
 * so leaving is one more deliberate key; in a field it is the field's. With two builders on a
 * page, each answers only the Escapes that are its own.
 */
export function useEscapeToLeave(
	ref: RefObject<HTMLDivElement | null>,
	widget: string,
	onCancel: () => void,
) {
	const start = useRef(widget);
	const latest = useRef({ widget, onCancel });
	latest.current = { widget, onCancel };
	useActive(ref);
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			const root = ref.current;
			if (event.key !== "Escape" || event.defaultPrevented || root === null) return;
			// Another part of the page (a second builder, the host's own UI) keeps its Escape.
			if (!owns(root, event)) return;
			if (latest.current.widget === start.current) latest.current.onCancel();
			else if (!isTyping(event)) root.querySelector<HTMLElement>("[data-builder-cancel]")?.focus();
		};
		globalThis.addEventListener("keydown", onKey);
		return () => {
			globalThis.removeEventListener("keydown", onKey);
		};
	}, [ref]);
}
