import { type RefObject, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useDashboards } from "./context";
import { Input } from "./primitives";

/**
 * Selects the whole link from its end back to its start, so one copy takes it and the field
 * shows where the link begins, not its last characters.
 */
function selectAll(field: HTMLInputElement) {
	field.setSelectionRange(0, field.value.length, "backward");
	field.scrollLeft = 0;
}

/**
 * The link to copy by hand, where the clipboard is refused (an iframe without clipboard-write,
 * plain http): in a read-only field, selected as it opens, so one copy takes it. Escape, Close,
 * a press outside it or focus moving out of it closes it: on a phone it sits at the foot of the
 * screen, over whatever focus moves to next. Share itself counts as inside, so its own press
 * closes the panel once rather than closing it and opening it again. Focus moves into the field,
 * so a screen reader reads the panel's line, the field's name, once.
 */
function CopyByHand({
	url,
	opener,
	onClose,
}: {
	url: string;
	opener: RefObject<HTMLElement | null>;
	/** `back` gives focus back to Share: on Escape and Close, not where a press put it elsewhere. */
	onClose: (back: boolean) => void;
}) {
	const { messages } = useDashboards();
	const said = useId();
	const panel = useRef<HTMLFieldSetElement>(null);
	const field = useRef<HTMLInputElement>(null);
	// Focus selects it (onFocus), so one copy takes the whole link. It has focus as it is drawn,
	// not a moment after: the panel opens on a press, in the browser, so there is always a layout.
	useLayoutEffect(() => {
		field.current?.focus();
	}, []);
	const inside = (target: EventTarget | null) =>
		target instanceof Node &&
		(panel.current?.contains(target) === true || opener.current?.contains(target) === true);
	useOutside(inside, () => {
		onClose(false);
	});
	return (
		<fieldset
			ref={panel}
			className="dd-share-panel"
			aria-labelledby={said}
			onBlur={(event) => {
				// Focus gone nowhere (the window left) keeps it; focus taken elsewhere closes it.
				if (event.relatedTarget !== null && !inside(event.relatedTarget)) onClose(false);
			}}
			onKeyDown={(event) => {
				if (event.key !== "Escape" || event.defaultPrevented) return;
				// The dashboard's own Escape closes panels and drills; this closes only the link. In the
				// drill's modal the browser's own Escape would close the dialog too, unless it is refused.
				event.preventDefault();
				event.stopPropagation();
				onClose(true);
			}}
		>
			<p id={said} className="dd-share-line">
				{messages.shareCopyByHand}
			</p>
			<Input
				ref={field}
				className="dd-share-link"
				readOnly
				value={url}
				aria-labelledby={said}
				onFocus={(event) => {
					selectAll(event.currentTarget);
				}}
			/>
			<button
				type="button"
				className="dd-button dd-quiet"
				onClick={() => {
					onClose(true);
				}}
			>
				{messages.close}
			</button>
		</fieldset>
	);
}

/**
 * Calls `onOutside` on a press anywhere `inside` says is not inside. It listens as its caller is
 * drawn, not a moment after: a press that lands before a later effect has run would be missed,
 * and what it should have closed stays open. Its caller is drawn after the press that asked for
 * it (the clipboard has answered since), so that press is never heard as one outside.
 */
function useOutside(inside: (target: EventTarget | null) => boolean, onOutside: () => void) {
	const latest = useRef({ inside, onOutside });
	latest.current = { inside, onOutside };
	useLayoutEffect(() => {
		const press = (event: Event) => {
			if (!latest.current.inside(event.target)) latest.current.onOutside();
		};
		document.addEventListener("pointerdown", press);
		return () => {
			document.removeEventListener("pointerdown", press);
		};
	}, []);
}

/** What Share has to say: nothing, that the link was copied, or the link to copy by hand. */
type Said = { copied: true } | { byHand: string } | undefined;

/** Clears "Link copied" after four seconds. */
function useGoes(said: Said, clear: () => void) {
	const latest = useRef(clear);
	latest.current = clear;
	// Each press says it afresh, so the four seconds start again from the latest.
	useEffect(() => {
		if (said === undefined || !("copied" in said)) return;
		const wait = setTimeout(() => {
			latest.current();
		}, 4000);
		return () => {
			clearTimeout(wait);
		};
	}, [said]);
}

/** Share: copies a link to this dashboard with its tab and filters, and says so. */
export function ShareButton({ link }: { link: () => string }) {
	const { messages } = useDashboards();
	const [said, setSaid] = useState<Said>();
	const button = useRef<HTMLButtonElement>(null);
	useGoes(said, () => {
		setSaid(undefined);
	});
	const share = async () => {
		// A press while the link to copy by hand is open closes it, and only that.
		if (said !== undefined && "byHand" in said) {
			setSaid(undefined);
			return;
		}
		const url = link();
		try {
			await navigator.clipboard.writeText(url);
			setSaid({ copied: true });
		} catch {
			setSaid({ byHand: url });
		}
	};
	// "Link copied" hangs from the button, over the page, so the header's buttons do not move as
	// it comes and goes; a press goes through it. The link to copy by hand is a panel to leave.
	return (
		<span className="dd-share">
			<button
				ref={button}
				type="button"
				className="dd-button dd-quiet"
				onClick={() => void share()}
			>
				{messages.share}
			</button>
			<span className="dd-share-said" role="status">
				{said !== undefined && "copied" in said ? messages.linkCopied : ""}
			</span>
			{said !== undefined && "byHand" in said ? (
				<CopyByHand
					url={said.byHand}
					opener={button}
					onClose={(back) => {
						setSaid(undefined);
						if (back) button.current?.focus();
					}}
				/>
			) : null}
		</span>
	);
}
