import { lazyPart } from "./lazy";
import type { StripProps } from "./tabs/actions";
import { onTabKey } from "./tabs/keys";

/** The tabs as a reader sees them: hidden when there is only one. */
function ReadTabs({ doc, current, onSelect }: Pick<StripProps, "doc" | "current" | "onSelect">) {
	if (doc.tabs.length < 2) return null;
	return (
		<div className="dd-tabs" role="tablist" aria-label={doc.meta.title} onKeyDown={onTabKey}>
			{doc.tabs.map((t) => (
				<button
					key={t.id}
					type="button"
					role="tab"
					aria-selected={t.id === current.id}
					tabIndex={t.id === current.id ? 0 : -1}
					onClick={() => {
						onSelect(t.id);
					}}
				>
					{t.title}
				</button>
			))}
		</div>
	);
}

/**
 * The tabs while editing. Only an editor opens them, so their module is loaded when editing
 * starts and a reader never downloads it; until it has come, the tabs are drawn as a reader's.
 */
const EditTabs = lazyPart<StripProps>(
	async () => (await import("./tabs/EditTabs")).EditTabs,
	ReadTabs,
);

/**
 * The tab strip. A reader sees the tabs (none for one tab); an editor can also add a tab, and
 * rename, move or remove each one from its menu. Every change is a draft command, so Undo,
 * Redo and the review list cover it.
 */
export function TabStrip(props: StripProps) {
	const reading = props.edit.draft === undefined || props.readOnly === true;
	return reading ? <ReadTabs {...props} /> : <EditTabs {...props} />;
}
