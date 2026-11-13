import type { Doc } from "@derive-dashboards/core";
import { useState } from "react";
import { useSWRConfig } from "swr";
import { useDashboards } from "./context";
import { LIST_KEY } from "./DashboardList";
import type { DraftEditor } from "./draft";
import { EditButton } from "./Editing";
import { History } from "./History";

/** The title: words to read, or while editing a field to rename the dashboard in place. */
function Title({ doc, edit }: { doc: Doc; edit: DraftEditor }) {
	const { messages } = useDashboards();
	const { mutate } = useSWRConfig();
	const [typed, setTyped] = useState<string>();
	if (edit.draft === undefined) return <h2 className="dd-title">{doc.meta.title}</h2>;
	const save = () => {
		const title = typed?.trim();
		setTyped(undefined);
		if (title !== undefined && title !== "" && title !== doc.meta.title)
			void edit.apply([{ type: "meta.set", title }]).then(() => mutate(LIST_KEY));
	};
	return (
		<input
			className="dd-title dd-title-input"
			aria-label={messages.dashboardTitle}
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
 * The dashboard's header: its title, Edit (or, while editing, + Add widget), and History,
 * which lists the published versions in place, each one restorable by those who may edit.
 */
type HeaderProps = {
	id: string;
	doc: Doc;
	version: number;
	canEdit: boolean;
	waiting: boolean;
	edit: DraftEditor;
	onAdd: () => void;
	onRestored: () => void;
};

export function Header(props: HeaderProps) {
	const { id, doc, version, canEdit, waiting, edit, onAdd, onRestored } = props;
	const { messages } = useDashboards();
	const [history, setHistory] = useState(false);
	const editing = edit.draft !== undefined;
	return (
		<header className="dd-header">
			<div className="dd-header-row">
				<Title doc={doc} edit={edit} />
				<div className="dd-header-actions">
					{editing || version === 0 ? null : (
						<button
							type="button"
							className="dd-button dd-quiet"
							aria-expanded={history}
							onClick={() => {
								setHistory(!history);
							}}
						>
							{messages.history}
						</button>
					)}
					<EditButton edit={edit} canEdit={canEdit} waiting={waiting} onAdd={onAdd} />
				</div>
			</div>
			{doc.meta.description === undefined ? null : (
				<p className="dd-description">{doc.meta.description}</p>
			)}
			{history && !editing ? (
				<History dashboardId={id} current={version} canRestore={canEdit} onRestored={onRestored} />
			) : null}
		</header>
	);
}
