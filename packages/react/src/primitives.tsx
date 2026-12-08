import {
	forwardRef,
	type InputHTMLAttributes,
	type ReactNode,
	type RefAttributes,
	type RefObject,
	type TextareaHTMLAttributes,
} from "react";
import { useHostComponents } from "./context";

/** One choice in a `Select`: the id it is picked by, and the words it shows. */
export type SelectItem = { id: string; label: string };

/** What a host's `Select` is drawn with, wherever the kit asks for one value from a few. */
export type SelectProps = {
	/** What is chosen, as a screen reader hears it: "Compare with". */
	label: string;
	items: readonly SelectItem[];
	chosen: string | undefined;
	onPick: (id: string) => void;
	className?: string;
	/** For a `<label for>` that names the control. */
	id?: string;
	describedBy?: string;
};

/** What a host's `Checkbox` is drawn with: the box and the words beside it, as one label. */
export type CheckboxProps = {
	checked: boolean;
	onChange: (checked: boolean) => void;
	children: ReactNode;
	className?: string;
	describedBy?: string;
};

/**
 * What a host's `Input` is drawn with: an input's own props, its ref included. The kit focuses and
 * selects through that ref, so the host's input must take it: with `forwardRef` on React 18, or as a
 * plain prop on React 19.
 */
export type InputProps = InputHTMLAttributes<HTMLInputElement> & RefAttributes<HTMLInputElement>;

/** What a host's `Textarea` is drawn with: a textarea's own props and ref, taken as `Input` takes its. */
export type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement> &
	RefAttributes<HTMLTextAreaElement>;

/**
 * What a host's `Popover` is drawn with: a panel for `anchor`, shown while `open`. It closes on
 * Escape and on a press outside by calling `onClose`, and gives focus back to the anchor. Inside an
 * open modal `<dialog>`, draw it within that dialog: the rest of the page is inert. A kit menu in
 * it focuses its own chosen item.
 */
export type PopoverProps = {
	anchor: RefObject<HTMLElement | null>;
	open: boolean;
	onClose: () => void;
	label: string;
	className?: string;
	/** "dialog" labels the panel; "none" when its content carries the role, as a menu does. */
	role?: "dialog" | "none";
	/** Which edge of the anchor the panel lines up with: its left ("start", the default) or its right. */
	align?: "start" | "end";
	children: ReactNode;
};

/** A text, number, date or search field: the host's `Input` where it gives one, else the kit's. */
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
	function Input(props, ref) {
		const Host = useHostComponents().Input;
		return Host === undefined ? <input ref={ref} {...props} /> : <Host ref={ref} {...props} />;
	},
);

/** A box to write in: the host's `Textarea` where it gives one, else the kit's. */
export const Textarea = forwardRef<
	HTMLTextAreaElement,
	TextareaHTMLAttributes<HTMLTextAreaElement>
>(function Textarea(props, ref) {
	const Host = useHostComponents().Textarea;
	return Host === undefined ? <textarea ref={ref} {...props} /> : <Host ref={ref} {...props} />;
});

/** A box to tick, with its words: the host's `Checkbox` where it gives one, else the kit's. */
export function Checkbox(props: CheckboxProps) {
	const Host = useHostComponents().Checkbox;
	if (Host !== undefined) return <Host {...props} />;
	return (
		<label className={props.className ?? "dd-check"}>
			<input
				type="checkbox"
				checked={props.checked}
				aria-describedby={props.describedBy}
				onChange={(event) => {
					props.onChange(event.target.checked);
				}}
			/>
			{props.children}
		</label>
	);
}
