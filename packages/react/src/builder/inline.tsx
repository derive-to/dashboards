import {
	type KeyboardEvent,
	type ReactNode,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";

/** The element focus was on as an editor opened: what opened it, where focus goes back when it closes. */
const openerNow = () => {
	const at = globalThis.document?.activeElement;
	return at instanceof HTMLElement && at !== document.body ? at : null;
};

/**
 * When an editor goes (closed, done, or Escape), focus goes back to what opened it ("+ Formula",
 * "+ Add", an entry), else to its section's add link, else to the section's first button, rather
 * than to the page. Only when focus fell to the page with it: a click elsewhere keeps its own.
 */
export function useFocusBack<T extends HTMLElement>() {
	const root = useRef<T>(null);
	// Read as the editor is first drawn, before it moves focus into itself.
	const [opener] = useState(openerNow);
	useEffect(() => {
		const section = root.current?.closest(".dd-builder-section");
		return () => {
			requestAnimationFrame(() => {
				if (document.activeElement !== null && document.activeElement !== document.body) return;
				const back = [
					opener,
					section?.querySelector<HTMLElement>(".dd-link"),
					section?.querySelector<HTMLElement>("button"),
				].find((one) => one?.isConnected === true);
				back?.focus();
			});
		};
	}, [opener]);
	return root;
}

/**
 * Escape closes the editor it was pressed in, and goes no further: not the builder (whose
 * Escape leaves it), nor an editor around this one. It closes it whether or not a host's dialog
 * already said it keeps the key, which it does by `preventDefault` before the kit sees it.
 */
function escapeCloses<T extends HTMLElement>(onClose: (() => void) | undefined) {
	return (event: KeyboardEvent<T>) => {
		if (event.key !== "Escape" || onClose === undefined) return;
		event.preventDefault();
		event.stopPropagation();
		onClose();
	};
}

/**
 * A part of the builder edited in place: Escape closes it, and focus goes back to what opened it.
 * It and a picker say `data-dd-editor`, which a host reads to know an Escape is the kit's: a host
 * whose own dialog closes on Escape keeps it open when the key's target is inside one, and the
 * kit closes that editor alone.
 */
export function Inline(props: {
	onClose: () => void;
	children: ReactNode;
	/**
	 * Drawn in place of what held focus (a field picked from a search, then its test): focus goes
	 * to its first control, where it would else fall to the page with what went.
	 */
	takesFocus?: boolean;
}) {
	const { onClose, children, takesFocus } = props;
	const root = useFocusBack<HTMLDivElement>();
	useLayoutEffect(() => {
		if (takesFocus !== true) return;
		root.current?.querySelector<HTMLElement>("button, input")?.focus({ preventScroll: true });
	}, [takesFocus, root]);
	return (
		// biome-ignore lint/a11y/useSemanticElements: a fieldset draws its own box, which a host's base styles reset unlike the kit's; the group is one editor's controls, and Escape closes them.
		<div
			ref={root}
			role="group"
			className="dd-inline"
			data-dd-editor=""
			onKeyDown={escapeCloses(onClose)}
		>
			{children}
		</div>
	);
}
