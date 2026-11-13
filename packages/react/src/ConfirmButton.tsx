import { useState } from "react";

/**
 * A button for a step that cannot be undone: the first press asks, in the button itself, and
 * the second does it. Leaving it (Escape, or focus moving on) takes the question back.
 */
export function ConfirmButton(props: {
	label: string;
	/** What the button says while it asks: the step, and that it cannot be undone. */
	confirm: string;
	busy: boolean;
	onConfirm: () => void;
}) {
	const [asking, setAsking] = useState(false);
	return (
		<button
			type="button"
			className={asking ? "dd-button dd-danger" : "dd-button"}
			aria-disabled={props.busy}
			onClick={() => {
				if (props.busy) return;
				if (asking) props.onConfirm();
				setAsking(!asking);
			}}
			onBlur={() => {
				setAsking(false);
			}}
			onKeyDown={(event) => {
				if (event.key === "Escape" && asking) {
					event.stopPropagation();
					setAsking(false);
				}
			}}
		>
			{asking ? props.confirm : props.label}
		</button>
	);
}
