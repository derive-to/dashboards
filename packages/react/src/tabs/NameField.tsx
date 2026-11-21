import { TITLE_MOST } from "@derive-to/dashboards-core";
import { type KeyboardEvent, useId, useRef, useState } from "react";
import { useDashboards } from "../context";

/** Takes focus with the whole name selected, so typing replaces it. Once, as it is drawn. */
const selectAll = (node: HTMLInputElement | null) => {
	node?.focus({ preventScroll: true });
	node?.select();
};

/**
 * A tab's name as a field, in the tab's place. Enter or leaving it keeps the new name; Escape
 * puts the old one back. An empty name is never kept: the field stays and says why. Keys typed
 * in it stay in it, so Space and the arrows never switch tabs.
 */
export function NameField(props: {
	title: string;
	/** The name typed, and whether Enter kept it (so focus goes back to the tab) or leaving did. */
	onCommit: (text: string, byKey: boolean) => void;
	onCancel: () => void;
}) {
	const { messages } = useDashboards();
	const [text, setText] = useState(props.title);
	const [empty, setEmpty] = useState(false);
	// Enter, then the blur as the field goes, would otherwise keep the name twice.
	const done = useRef(false);
	const errorId = useId();
	const commit = (byKey: boolean) => {
		if (done.current) return;
		if (text.trim() === "") {
			setEmpty(true);
			return;
		}
		done.current = true;
		props.onCommit(text, byKey);
	};
	const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
		event.stopPropagation();
		if (event.key === "Enter") {
			event.preventDefault();
			commit(true);
		} else if (event.key === "Escape") {
			event.preventDefault();
			done.current = true;
			props.onCancel();
		}
	};
	return (
		<span className="dd-tab-name">
			<input
				ref={selectAll}
				type="text"
				className="dd-tab-input"
				aria-label={messages.tabName}
				aria-invalid={empty}
				aria-describedby={empty ? errorId : undefined}
				size={Math.max(text.length, 4)}
				// No more than a title may hold: a longer one is refused only once the field has closed.
				maxLength={TITLE_MOST}
				value={text}
				onChange={(event) => {
					setText(event.target.value);
					setEmpty(false);
				}}
				onKeyDown={onKeyDown}
				onBlur={() => {
					commit(false);
				}}
			/>
			{empty ? (
				<span id={errorId} className="dd-tab-error" role="alert">
					{messages.tabNameEmpty}
				</span>
			) : null}
		</span>
	);
}
