import type { Doc } from "@derive-to/dashboards-core";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useSWRConfig } from "swr";
import { useDashboards } from "./context";
import { LIST_KEY } from "./DashboardList";
import type { DraftEditor } from "./draft";
import { EditButton } from "./Editing";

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
	// Its own tooltip: a name longer than the page ends in an ellipsis.
	if (!editing)
		return (
			<h2 className="dd-title" title={doc.meta.title}>
				{doc.meta.title}
			</h2>
		);
	const save = () => {
		const title = typed?.trim();
		setTyped(undefined);
		if (title !== undefined && title !== "" && title !== doc.meta.title)
			void edit.apply([{ type: "meta.set", title }]).then(() => mutate(LIST_KEY));
	};
	return (
		<input
			ref={field}
			className="dd-title dd-title-input"
			aria-label={messages.dashboardTitle}
			maxLength={500}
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

/** Share: copies a link to this dashboard with its tab and filters, and says so. */
function ShareButton({ link }: { link: () => string }) {
	const { messages } = useDashboards();
	const [said, setSaid] = useState<string>();
	// "Link copied" goes after a few seconds; a link to copy by hand stays until the next press.
	useEffect(() => {
		if (said !== messages.linkCopied) return;
		const wait = setTimeout(() => {
			setSaid(undefined);
		}, 4000);
		return () => {
			clearTimeout(wait);
		};
	}, [said, messages.linkCopied]);
	const share = async () => {
		const url = link();
		try {
			await navigator.clipboard.writeText(url);
			setSaid(messages.linkCopied);
		} catch {
			// Without clipboard access, the link is shown to copy by hand.
			setSaid(url);
		}
	};
	// What it says hangs from the button, over the page: said in the header's own flow, it pushed
	// the buttons beside it along as it came and went.
	return (
		<span className="dd-share">
			<button type="button" className="dd-button dd-quiet" onClick={() => void share()}>
				{messages.share}
			</button>
			<span className="dd-share-said" role="status">
				{said ?? ""}
			</span>
		</span>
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
