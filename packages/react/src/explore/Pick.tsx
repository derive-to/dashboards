import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { useDashboards } from "../context";
import { Popover } from "../filters/popover";

/** A small chevron after a pick's words: it opens a menu. */
function Chevron() {
	return (
		<svg
			className="dd-explore-chevron"
			viewBox="0 0 12 12"
			width="12"
			height="12"
			aria-hidden="true"
		>
			<path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.3" />
		</svg>
	);
}

/** Which edge of a pick its menu lines up with: its right on the right half of the page. */
function alignOf(button: HTMLElement | null): "start" | "end" {
	const box = button?.getBoundingClientRect();
	const width = document.documentElement.clientWidth || window.innerWidth;
	return box !== undefined && box.left + box.width / 2 > width / 2 ? "end" : "start";
}

type PickProps = {
	/** What the pick is, for a screen reader: "Number". */
	role: string;
	text: string;
	/** A slot with nothing in it: dashed, its words quiet. */
	empty?: boolean;
	/** The pick's own class beside `dd-explore-pick`: the dashed "+ Filter". */
	className?: string;
	/** Its name when it is not "role: text", as "+ Filter" is "Add a filter". */
	name?: string;
	/** What the pick opens: a menu, which carries its own role, or a dialog named `label`. */
	opens: "menu" | "dialog";
	/** The popover's own role where it is not what `opens` says: a menu that may become an editor. */
	popRole?: "none" | "dialog";
	label: string;
	/** Whether a chevron follows the words; not on "+ Filter". */
	chevron?: boolean;
	/** Open as it is drawn: a pick just added, such as a second number. */
	startsOpen?: boolean;
	/** Closed without a choice, for a pick just added to go again. */
	onClose?: () => void;
	children: (close: () => void) => ReactNode;
};

/**
 * One part of the sentence that can change: a button that reads what it holds and opens its
 * menu under it, the kit's popover, lined up with its right edge on the right half of the page.
 */
export function Pick(props: PickProps) {
	const { messages } = useDashboards();
	const button = useRef<HTMLButtonElement>(null);
	const [open, setOpen] = useState(props.startsOpen === true);
	const [align, setAlign] = useState<"start" | "end">("start");
	// A pick drawn open was never pressed, so its side is read as it is drawn.
	const { startsOpen } = props;
	useLayoutEffect(() => {
		if (startsOpen === true) setAlign(alignOf(button.current));
	}, [startsOpen]);
	const close = () => {
		setOpen(false);
		props.onClose?.();
	};
	return (
		<>
			<button
				ref={button}
				type="button"
				className={["dd-explore-pick", props.className].filter(Boolean).join(" ")}
				data-empty={props.empty === true}
				aria-haspopup={props.popRole === "dialog" ? "dialog" : props.opens}
				aria-expanded={open}
				aria-label={props.name ?? messages.explorePick(props.role, props.text)}
				onClick={() => {
					setAlign(alignOf(button.current));
					setOpen(!open);
				}}
			>
				{props.text}
				{props.chevron === false ? null : <Chevron />}
			</button>
			<Popover
				anchor={button}
				open={open}
				onClose={close}
				label={props.label}
				role={props.popRole ?? (props.opens === "menu" ? "none" : "dialog")}
				align={align}
				className="dd-explore-pop"
			>
				{props.children(close)}
			</Popover>
		</>
	);
}
