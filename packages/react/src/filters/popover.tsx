import { type ReactNode, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useHostComponents } from "../context";
import type { PopoverProps } from "../primitives";
import { type Align, type Place, placeOf } from "./place";
import { useLayout, usePortalMotion } from "./portal-motion";

type Anchor = RefObject<HTMLElement | null>;
type Panel = RefObject<HTMLDivElement | null>;

/**
 * The room a panel may take: the window less a scrollbar that takes room (Windows, and macOS
 * set to always show one), which is the root element's box. The window's own size counts that
 * scrollbar in, and a panel placed by it ends under the bar. Where the root has no box, the
 * window's size.
 */
function viewportOf(): { width: number; height: number } {
	const root = document.documentElement;
	return {
		width: root.clientWidth > 0 ? root.clientWidth : window.innerWidth,
		height: root.clientHeight > 0 ? root.clientHeight : window.innerHeight,
	};
}

/** The panel's place while open, kept up to date as it resizes and the page scrolls. */
function usePlace(open: boolean, anchor: Anchor, panel: Panel, align: Align): Place | null {
	const [place, setPlace] = useState<Place | null>(null);
	const measure = useCallback(() => {
		const a = anchor.current?.getBoundingClientRect();
		const p = panel.current;
		if (a === undefined || p === null) return;
		// Its layout size: its drawn box is smaller while it scales in.
		const size = { width: p.offsetWidth, height: p.offsetHeight };
		setPlace(placeOf(a, size, viewportOf(), align));
	}, [anchor, panel, align]);
	useLayout(() => {
		if (!open) {
			setPlace(null);
			return;
		}
		measure();
		const observer = new ResizeObserver(measure);
		if (panel.current !== null) observer.observe(panel.current);
		window.addEventListener("resize", measure);
		window.addEventListener("scroll", measure, true);
		return () => {
			observer.disconnect();
			window.removeEventListener("resize", measure);
			window.removeEventListener("scroll", measure, true);
		};
	}, [open, measure, panel]);
	return place;
}

const lostFocus = () => document.activeElement === null || document.activeElement === document.body;

/** Closes on Escape (from inside, its anchor, or nowhere) and on a press outside both. */
function useDismiss(open: boolean, anchor: Anchor, panel: Panel, onClose: () => void) {
	useEffect(() => {
		if (!open) return;
		const inside = (t: Node | null) =>
			panel.current?.contains(t) === true || anchor.current?.contains(t) === true;
		const onDown = (e: PointerEvent) => {
			const t = e.target instanceof Element ? e.target : null;
			// A press inside another of the bar's panels (a menu opened from this one) is inside.
			if (!inside(t) && (t?.closest(".dd-fb-pop") ?? null) === null) onClose();
		};
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== "Escape" || !(lostFocus() || inside(document.activeElement))) return;
			// Handled here: a modal dialog the panel sits in must not take it as its own cancel.
			e.preventDefault();
			e.stopPropagation();
			onClose();
		};
		document.addEventListener("pointerdown", onDown, true);
		document.addEventListener("keydown", onKey, true);
		return () => {
			document.removeEventListener("pointerdown", onDown, true);
			document.removeEventListener("keydown", onKey, true);
		};
	}, [open, onClose, anchor, panel]);
}

/**
 * When it closes with focus inside (or lost with the panel), focus goes back to what opened it,
 * or, when a pick redrew the chip, to the chip's value.
 */
function useFocusBack(open: boolean, anchor: Anchor, panel: Panel) {
	useEffect(() => {
		if (!open) return;
		const at = document.activeElement;
		const opener = at instanceof HTMLElement && anchor.current?.contains(at) === true ? at : null;
		const box = panel.current;
		return () => {
			if (!lostFocus() && box?.contains(document.activeElement) !== true) return;
			requestAnimationFrame(() => {
				if (!lostFocus()) return;
				// The anchor is itself the opener when a button opens its own menu.
				const own = anchor.current?.matches("[aria-haspopup]") === true ? anchor.current : null;
				const back =
					opener?.isConnected === true
						? opener
						: (own ?? anchor.current?.querySelector<HTMLElement>(".dd-fb-value, [aria-haspopup]"));
				back?.focus({ preventScroll: true });
			});
		};
	}, [open, anchor, panel]);
}

/** Focuses the first field, or the first button, once the panel is placed (hidden takes none). */
function useFocusFirst(open: boolean, placed: boolean, panel: Panel) {
	const focused = useRef(false);
	useEffect(() => {
		if (!open) {
			focused.current = false;
			return;
		}
		if (!placed || focused.current) return;
		focused.current = true;
		if (panel.current?.contains(document.activeElement) === true) return;
		const box = panel.current;
		if (box === null) return;
		const first = firstIn(box);
		first?.focus({ preventScroll: true });
		// The page stays still, and a long menu scrolls itself to the one chosen.
		if (first !== null)
			box.scrollTop = Math.max(0, first.offsetTop + first.offsetHeight - box.clientHeight);
	}, [open, placed, panel]);
}

/** The chosen item of a menu, else the first field or button. */
const firstIn = (box: HTMLElement) =>
	box.querySelector<HTMLElement>("[aria-checked=true]") ??
	box.querySelector<HTMLElement>("input, [role=option], button:not([disabled])");

/** The panel's side and position; hidden off screen until it is measured. */
const placed = (place: Place | null) => ({
	"data-side": place?.up === true ? "top" : "bottom",
	style: {
		position: "fixed",
		top: place?.top ?? -9999,
		left: place?.left ?? -9999,
		visibility: place === null ? "hidden" : "visible",
	} as const,
});

/**
 * A panel under its anchor, drawn at the end of <body> so no overflow or stacking context of the
 * host clips it. It flips above when there is no room below, stays inside the viewport, follows
 * scrolling, closes on Escape or a press outside, and gives focus back on close.
 * The panel carries `dd-fb-pop`; style it like anything else.
 */
function KitPopover({
	anchor,
	open,
	onClose,
	label,
	className,
	role = "dialog",
	align = "start",
	children,
}: {
	anchor: Anchor;
	open: boolean;
	onClose: () => void;
	label: string;
	className?: string;
	/** "dialog" (the default) labels the panel; "none" when its content carries the role, as a menu does. */
	role?: "dialog" | "none";
	/** Which edge of the anchor the panel lines up with; its left by default. */
	align?: Align;
	children: ReactNode;
}) {
	const panel = useRef<HTMLDivElement>(null);
	const mode = usePortalMotion(open, anchor, panel);
	const place = usePlace(open, anchor, panel, align);
	useDismiss(open, anchor, panel, onClose);
	useFocusBack(open, anchor, panel);
	useFocusFirst(open, place !== null, panel);
	if (!open) return null;
	return createPortal(
		<div
			ref={panel}
			data-dd-motion={mode}
			{...(role === "dialog" ? { role, "aria-label": label } : { role })}
			className={className === undefined ? "dd-fb dd-fb-pop" : `dd-fb dd-fb-pop ${className}`}
			{...placed(place)}
		>
			{children}
		</div>,
		layerOf(anchor),
	);
}

/**
 * Where the panel is drawn: in the open dialog that holds its anchor, since a modal dialog makes
 * the rest of the page inert, else at the end of <body>.
 */
const layerOf = (anchor: Anchor): HTMLElement =>
	anchor.current?.closest<HTMLElement>("dialog[open]") ?? document.body;

/**
 * Every panel the kit opens: the host's `Popover` where it gives one, else the kit's own. The
 * kit's content in a host's panel keeps the kit's type and sizes (`dd-fb`), as in its own.
 */
export function Popover(props: PopoverProps) {
	const Host = useHostComponents().Popover;
	if (Host === undefined) return <KitPopover {...props} />;
	return (
		<Host {...props}>
			<div className="dd-fb">{props.children}</div>
		</Host>
	);
}
