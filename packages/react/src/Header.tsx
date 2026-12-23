import { type CommandBody, type Doc, TITLE_MOST } from "@derive-to/dashboards-core";
import {
	type ChangeEvent,
	type KeyboardEvent,
	type ReactNode,
	useEffect,
	useRef,
	useState,
} from "react";
import { useSWRConfig } from "swr";
import { useDashboards } from "./context";
import { LIST_KEY } from "./DashboardList";
import { useDebounced } from "./debounce";
import type { DraftEditor } from "./draft";
import { EditButton } from "./Editing";
import { Input } from "./primitives";
import { ShareButton } from "./Share";

/** How long typing in the title or the description pauses before it is saved. */
const TITLE_PAUSE_MS = 800;

/**
 * A field that renames something of the dashboard: what is typed is kept here until the draft has
 * it, saved when typing pauses and on leaving the field, so Review and publish counts it at once.
 */
function useTyped(a: {
	edit: DraftEditor;
	now: string;
	/** Whether nothing typed is a value to save, or no name at all. */
	mayBeEmpty: boolean;
	change: (text: string) => CommandBody;
}) {
	const { edit, now } = a;
	const { mutate } = useSWRConfig();
	const [typed, setTyped] = useState<string>();
	const save = () => {
		const text = typed?.trim();
		if (text === undefined || text === now || (text === "" && !a.mayBeEmpty)) {
			setTyped(undefined);
			return;
		}
		const submitted = typed;
		void edit.apply([a.change(text)], () => {
			setTyped((still) => (still === submitted ? undefined : still));
			void mutate(LIST_KEY).catch(() => {
				// Updating the list is best effort once the write has completed.
			});
		});
	};
	const settled = useDebounced(typed, TITLE_PAUSE_MS);
	const saveNow = useRef(save);
	saveNow.current = save;
	useEffect(() => {
		// Only a settled value saves; typing on restarts the wait.
		if (settled !== undefined && settled === typed) saveNow.current();
	}, [settled, typed]);
	return {
		readOnly: edit.retrying,
		value: typed ?? now,
		onChange: (event: ChangeEvent<HTMLInputElement>) => {
			setTyped(event.target.value);
		},
		onBlur: save,
		onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => {
			if (event.key === "Enter") event.currentTarget.blur();
			if (event.key === "Escape") setTyped(undefined);
		},
	};
}

/** The title: words to read, or while editing a field to rename the dashboard in place. */
function Title({ doc, edit, isNew }: { doc: Doc; edit: DraftEditor; isNew: boolean }) {
	const { messages } = useDashboards();
	const { title } = doc.meta;
	const field = useRef<HTMLInputElement>(null);
	const editing = edit.draft !== undefined;
	const typing = useTyped({
		edit,
		now: title,
		mayBeEmpty: false,
		change: (text) => ({ type: "meta.set", title: text }),
	});
	// A new dashboard starts with its name: the field has focus with "Untitled" selected to type over.
	useEffect(() => {
		if (isNew && editing) field.current?.select();
	}, [isNew, editing]);
	// Its own tooltip: a name longer than the page ends in an ellipsis.
	if (!editing)
		return (
			<h2 className="dd-title" title={title}>
				{title}
			</h2>
		);
	return (
		<Input
			ref={field}
			className="dd-title dd-title-input"
			aria-label={messages.dashboardTitle}
			maxLength={TITLE_MOST}
			{...typing}
		/>
	);
}

/** The line under the title: words to read, or while editing a field, empty where there is none. */
function Description({ doc, edit }: { doc: Doc; edit: DraftEditor }) {
	const { messages } = useDashboards();
	const { description = "" } = doc.meta;
	const typing = useTyped({
		edit,
		now: description,
		mayBeEmpty: true,
		change: (text) => ({ type: "meta.set", description: text }),
	});
	if (edit.draft === undefined)
		return description === "" ? null : <p className="dd-description">{description}</p>;
	const label = messages.dashboardDescription;
	return (
		<Input
			className="dd-description dd-description-input"
			aria-label={label}
			placeholder={label}
			{...typing}
		/>
	);
}

/**
 * The dashboard's header: its title (a field while editing), Share, History (which opens the
 * timeline in the side panel) and Edit (or, while editing, + Add widget).
 */
type HeaderProps = {
	doc: Doc;
	version: number;
	/** Made by this viewer and never published: the title is selected to name it. */
	unpublished?: boolean;
	canEdit: boolean;
	waiting: boolean;
	edit: DraftEditor;
	historyOpen: boolean;
	onAdd: () => void;
	onHistory: () => void;
	link: () => string;
	/** The filter bar, which sits with the header's buttons at the end of the title's row. */
	filters: ReactNode;
};

export function Header(props: HeaderProps) {
	const { doc, version, canEdit, waiting, edit } = props;
	const { messages } = useDashboards();
	const editing = edit.draft !== undefined;
	return (
		<header className="dd-header">
			<div className="dd-header-row">
				<Title doc={doc} edit={edit} isNew={props.unpublished === true} />
				<div className="dd-header-controls">
					{props.filters}
					<div className="dd-header-actions">
						{/* Never published, a link opens for no one else: there is nothing to share yet. */}
						{/* While editing, a link would open the published version, not this draft. */}
						{props.unpublished === true || editing ? null : <ShareButton link={props.link} />}
						{editing || version === 0 ? null : (
							<button
								type="button"
								className="dd-button dd-quiet"
								aria-expanded={props.historyOpen}
								onClick={props.onHistory}
							>
								{messages.history}
							</button>
						)}
						<EditButton edit={edit} canEdit={canEdit} waiting={waiting} onAdd={props.onAdd} />
					</div>
				</div>
			</div>
			<Description doc={doc} edit={edit} />
		</header>
	);
}
