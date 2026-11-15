import {
	type ReactNode,
	type RefObject,
	useCallback,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { createPortal } from "react-dom";

const GAP = 6;
const MARGIN = 8;

/**
 * A panel under its anchor, drawn at the end of <body> so no overflow or stacking context of the
 * host clips it. It flips above when there is no room below, stays inside the viewport, follows
 * scrolling, closes on Escape or a press outside, and gives focus back to the anchor on close.
 * The panel carries `dd-fb-pop`; style it like anything else.
 */
export function Popover({
	anchor,
	open,
	onClose,
	label,
	className,
	children,
}: {
	anchor: RefObject<HTMLElement | null>;
	open: boolean;
	onClose: () => void;
	label: string;
	className?: string;
	children: ReactNode;
}) {
	const panel = useRef<HTMLDivElement>(null);
	const [place, setPlace] = useState<{ top: number; left: number; up: boolean } | null>(null);

	const measure = useCallback(() => {
		const a = anchor.current?.getBoundingClientRect();
		const p = panel.current?.getBoundingClientRect();
		if (a === undefined || p === undefined) return;
		const below = window.innerHeight - a.bottom - GAP;
		const up = below < p.height + MARGIN && a.top > below;
		const top = up ? Math.max(MARGIN, a.top - GAP - p.height) : a.bottom + GAP;
		const left = Math.min(Math.max(MARGIN, a.left), window.innerWidth - p.width - MARGIN);
		setPlace({ top, left: Math.max(MARGIN, left), up });
	}, [anchor]);

	useLayoutEffect(() => {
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
	}, [open, measure]);

	// Close on Escape or a press outside both the panel and its anchor.
	useEffect(() => {
		if (!open) return;
		const onDown = (e: PointerEvent) => {
			const t = e.target as Node;
			if (panel.current?.contains(t) || anchor.current?.contains(t)) return;
			// A press inside another of the bar's panels (a menu opened from this one) is inside.
			if ((t as Element).closest?.(".dd-fb-pop")) return;
			onClose();
		};
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== "Escape") return;
			const at = document.activeElement;
			const lost = at === null || at === document.body;
			if (!lost && !panel.current?.contains(at) && !anchor.current?.contains(at)) return;
			e.stopPropagation();
			onClose();
		};
		document.addEventListener("pointerdown", onDown, true);
		document.addEventListener("keydown", onKey, true);
		return () => {
			document.removeEventListener("pointerdown", onDown, true);
			document.removeEventListener("keydown", onKey, true);
		};
	}, [open, onClose, anchor]);

	// When it closes with focus inside (or lost with the panel), focus goes back to what opened it,
	// or, when a pick redrew the chip, to the chip's value.
	useEffect(() => {
		if (!open) return;
		const at = document.activeElement;
		const opener = at instanceof HTMLElement && anchor.current?.contains(at) ? at : null;
		const box = panel.current;
		return () => {
			const now = document.activeElement;
			if (now !== null && now !== document.body && !box?.contains(now)) return;
			requestAnimationFrame(() => {
				const lost = document.activeElement === null || document.activeElement === document.body;
				if (!lost) return;
				const back =
					opener?.isConnected === true
						? opener
						: (anchor.current?.querySelector<HTMLElement>(".dd-fb-value, [aria-haspopup]") ?? null);
				back?.focus({ preventScroll: true });
			});
		};
	}, [open, anchor]);

	// Focus the first field, or the first button, once it is placed (a hidden panel takes no focus).
	const placed = place !== null;
	const focused = useRef(false);
	useEffect(() => {
		if (!open) {
			focused.current = false;
			return;
		}
		if (!placed || focused.current) return;
		focused.current = true;
		if (panel.current?.contains(document.activeElement)) return;
		const first = panel.current?.querySelector<HTMLElement>(
			"input, [role=option], button:not([disabled])",
		);
		first?.focus({ preventScroll: true });
	}, [open, placed]);

	if (!open) return null;
	return createPortal(
		<div
			ref={panel}
			role="dialog"
			aria-label={label}
			className={className === undefined ? "dd-fb dd-fb-pop" : `dd-fb dd-fb-pop ${className}`}
			data-side={place?.up === true ? "top" : "bottom"}
			style={{
				position: "fixed",
				top: place?.top ?? -9999,
				left: place?.left ?? -9999,
				visibility: place === null ? "hidden" : "visible",
			}}
		>
			{children}
		</div>,
		document.body,
	);
}
