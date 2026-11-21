import { type RefObject, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useDashboards } from "./context";

/**
 * The link to copy by hand, where the clipboard is refused (an iframe without clipboard-write,
 * plain http): in a read-only field, selected as it opens, so one copy takes it. Escape, Close
 * or a press outside it closes it. Focus moves into the field, so a screen reader reads the
 * panel's line, the field's name, once.
 */
function CopyByHand({
	url,
	onClose,
}: {
	url: string;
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
	useOutside(panel, () => {
		onClose(false);
	});
	return (
		<fieldset
			ref={panel}
			className="dd-share-panel"
			aria-labelledby={said}
			onKeyDown={(event) => {
				if (event.key !== "Escape") return;
				// The dashboard's own Escape closes panels and drills; this closes only the link.
				event.stopPropagation();
				onClose(true);
			}}
		>
			<p id={said} className="dd-share-line">
				{messages.shareCopyByHand}
			</p>
			<input
				ref={field}
				className="dd-share-link"
				readOnly
				value={url}
				aria-labelledby={said}
				onFocus={(event) => {
					event.currentTarget.select();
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

/** Calls `onOutside` on a press anywhere but inside `inside`. */
function useOutside(inside: RefObject<HTMLElement | null>, onOutside: () => void) {
	const latest = useRef(onOutside);
	latest.current = onOutside;
	useEffect(() => {
		const press = (event: Event) => {
			if (event.target instanceof Node && inside.current?.contains(event.target) === true) return;
			latest.current();
		};
		document.addEventListener("pointerdown", press);
		return () => {
			document.removeEventListener("pointerdown", press);
		};
	}, [inside]);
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
					onClose={(back) => {
						setSaid(undefined);
						if (back) button.current?.focus();
					}}
				/>
			) : null}
		</span>
	);
}
