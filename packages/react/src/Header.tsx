import { type Doc, TITLE_MOST } from "@derive-to/dashboards-core";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useSWRConfig } from "swr";
import { useDashboards } from "./context";
import { LIST_KEY } from "./DashboardList";
import { useDebounced } from "./debounce";
import type { DraftEditor } from "./draft";
import { EditButton } from "./Editing";
import { Input } from "./primitives";
import { ShareButton } from "./Share";

/** How long typing in the title pauses before the name is saved. */
const TITLE_PAUSE_MS = 800;

/** The title: words to read, or while editing a field to rename the dashboard in place. */
function Title({ doc, edit, isNew }: { doc: Doc; edit: DraftEditor; isNew: boolean }) {
	const { messages } = useDashboards();
	const { mutate } = useSWRConfig();
	const [typed, setTyped] = useState<string>();
	const field = useRef<HTMLInputElement>(null);
	const editing = edit.draft !== undefined;
	// A new dashboard starts with its name: the field has focus with "Untitled" selected to type over.
	useEffect(() => {
		if (isNew && editing) field.current?.select();
	}, [isNew, editing]);
	// A pause in typing saves the name too, so Review and publish counts it without leaving the field.
	const settled = useDebounced(typed, TITLE_PAUSE_MS);
	const saveNow = useRef<() => void>(() => {});
	useEffect(() => {
		// Only a settled value saves; typing on restarts the wait.
		if (settled !== undefined && settled === typed) saveNow.current();
	}, [settled, typed]);
	// Its own tooltip: a name longer than the page ends in an ellipsis.
	if (!editing)
		return (
			<h2 className="dd-title" title={doc.meta.title}>
				{doc.meta.title}
			</h2>
		);
	const save = () => {
		const title = typed?.trim();
		if (title === undefined || title === "" || title === doc.meta.title) {
			setTyped(undefined);
			return;
		}
		const submitted = typed;
		void edit.apply([{ type: "meta.set", title }], () => {
			setTyped((now) => (now === submitted ? undefined : now));
			void mutate(LIST_KEY).catch(() => {
				// Updating the list is best effort once the write has completed.
			});
		});
	};
	saveNow.current = save;
	return (
		<Input
			ref={field}
			className="dd-title dd-title-input"
			aria-label={messages.dashboardTitle}
			maxLength={TITLE_MOST}
			readOnly={edit.retrying}
			value={typed ?? doc.meta.title}
			onChange={(event) => {
				setTyped(event.target.value);
			}}
			onBlur={save}
			onKeyDown={(event) => {
				if (event.key === "Enter") event.currentTarget.blur();
				if (event.key === "Escape") setTyped(undefined);
			}}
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
			{doc.meta.description === undefined ? null : (
				<p className="dd-description">{doc.meta.description}</p>
			)}
		</header>
	);
}
