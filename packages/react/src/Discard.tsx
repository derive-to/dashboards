import { useEffect, useId, useRef, useState } from "react";
import { useDashboards } from "./context";
import type { DraftEditor } from "./draft";
import type { Held } from "./held";
import { isShifted } from "./marks";

/**
 * Discard, asked once in the bar itself: the draft cannot be recovered. A dashboard never
 * published goes with its draft, and the question says so.
 */
export function DiscardButton({ edit, isNew = false }: { edit: DraftEditor; isNew?: boolean }) {
	const { messages } = useDashboards();
	const [asking, setAsking] = useState(false);
	// Asking, focus goes to Keep editing; answered, back to Discard. Escape keeps editing.
	const discard = useRef<HTMLButtonElement>(null);
	const keep = useRef<HTMLButtonElement>(null);
	const answered = useRef(false);
	useEffect(() => {
		if (asking) keep.current?.focus();
		else if (answered.current) discard.current?.focus();
	}, [asking]);
	const ask = (on: boolean) => {
		answered.current = !on;
		setAsking(on);
	};
	// Nothing changed yet: the button just leaves, with nothing to ask about.
	const untouched =
		!isNew && !edit.unsent && (edit.draft?.changes.filter((c) => !isShifted(c)).length ?? 0) === 0;
	if (!asking)
		return (
			<button
				ref={discard}
				type="button"
				className="dd-button dd-quiet"
				aria-disabled={edit.busy || edit.retrying}
				onClick={() => {
					if (edit.busy || edit.retrying) return;
					if (untouched) void edit.discard();
					else ask(true);
				}}
			>
				{untouched ? messages.doneEditing : messages.discard}
			</button>
		);
	return (
		<DiscardAsk
			edit={edit}
			isNew={isNew}
			keep={keep}
			onKeep={() => {
				ask(false);
			}}
		/>
	);
}

/** After a discard the bar is gone: say so, and put focus back on Edit. */
function saidAndBack(text: string) {
	requestAnimationFrame(() => {
		const said = document.querySelector(".dd-placed");
		if (said !== null) said.textContent = text;
		document.querySelector<HTMLElement>("[data-focus-after]")?.focus();
	});
}

/** Escape answers "keep": the question goes, and nothing else Escape does happens with it. */
function useEscape(onEscape: () => void) {
	const latest = useRef(onEscape);
	latest.current = onEscape;
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (event.key !== "Escape") return;
			event.stopImmediatePropagation();
			latest.current();
		};
		globalThis.addEventListener("keydown", onKey, { capture: true });
		return () => {
			globalThis.removeEventListener("keydown", onKey, { capture: true });
		};
	}, []);
}

/** A question asked in the bar: what goes, Keep editing, and the step itself. */
function BarAsk(props: {
	question: string;
	confirm: string;
	busy: boolean;
	keep: Held<HTMLButtonElement>;
	onKeep: () => void;
	onConfirm: () => void;
}) {
	const { messages } = useDashboards();
	useEscape(props.onKeep);
	const question = useId();
	return (
		<span className="dd-row">
			{/* The question is read with the button that has focus, not left unspoken. */}
			<span id={question}>{props.question}</span>
			<button
				ref={props.keep}
				type="button"
				className="dd-button dd-quiet"
				aria-describedby={question}
				onClick={props.onKeep}
			>
				{messages.keepEditing}
			</button>
			<button
				type="button"
				className="dd-button dd-danger"
				disabled={props.busy}
				onClick={props.onConfirm}
			>
				{props.confirm}
			</button>
		</span>
	);
}

/** The question Discard asks in the bar: how many changes go, Keep editing, and the step itself. */
function DiscardAsk(props: {
	edit: DraftEditor;
	isNew: boolean;
	keep: Held<HTMLButtonElement>;
	onKeep: () => void;
}) {
	const { messages } = useDashboards();
	const { edit, isNew, onKeep } = props;
	return (
		<BarAsk
			question={
				isNew
					? messages.deleteNewAsk
					: messages.discardAsk(edit.draft?.changes.filter((c) => !isShifted(c)).length ?? 0)
			}
			confirm={isNew ? messages.deleteNewConfirm : messages.discardConfirm}
			busy={edit.busy || edit.retrying}
			keep={props.keep}
			onKeep={onKeep}
			onConfirm={() => {
				const discard = async () => {
					if (!(await edit.discard())) {
						onKeep();
						return;
					}
					if (!isNew) saidAndBack(messages.changesDiscarded);
				};
				void discard();
			}}
		/>
	);
}

/** Delete, where the viewer may delete this dashboard for everyone; nothing where not. */
export const DeleteIfAllowed = (props: { edit: DraftEditor; allowed: boolean }) =>
	props.allowed ? <DeleteButton edit={props.edit} /> : null;

/**
 * Delete, for a published dashboard the viewer may manage: asked once in the bar, since it goes
 * for everyone. Its versions are kept on the server; the host's `onRemoved` opens another.
 */
function DeleteButton({ edit }: { edit: DraftEditor }) {
	const { messages } = useDashboards();
	const [asking, setAsking] = useState(false);
	const button = useRef<HTMLButtonElement>(null);
	const keep = useRef<HTMLButtonElement>(null);
	const answered = useRef(false);
	useEffect(() => {
		if (asking) keep.current?.focus();
		else if (answered.current) button.current?.focus();
	}, [asking]);
	const ask = (on: boolean) => {
		answered.current = !on;
		setAsking(on);
	};
	if (!asking)
		return (
			<button
				ref={button}
				type="button"
				className="dd-button dd-quiet"
				aria-disabled={edit.busy || edit.retrying}
				onClick={() => {
					if (!(edit.busy || edit.retrying)) ask(true);
				}}
			>
				{messages.deleteDashboard}
			</button>
		);
	return (
		<BarAsk
			question={messages.deleteAsk}
			confirm={messages.deleteNewConfirm}
			busy={edit.busy || edit.retrying}
			keep={keep}
			onKeep={() => {
				ask(false);
			}}
			onConfirm={() => {
				const run = async () => {
					if (!(await edit.archive())) ask(false);
				};
				void run();
			}}
		/>
	);
}
