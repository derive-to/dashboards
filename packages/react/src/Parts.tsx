import type { DraftResponse } from "@derive-to/dashboards-core";
import { useDashboards } from "./context";
import type { AddWidgetProps, DashboardProps } from "./Dashboard";
import { DrillSide } from "./drill/board";
import { Hosted } from "./Hosted";
import { lazyPart } from "./lazy";
import { PublishedNotice } from "./Notice";
import { OwnCache } from "./own-cache";
import type { Board } from "./useBoard";
import { linkTo } from "./view";
import { useWriteRetry } from "./write-retry";

// The parts an editor opens: a viewer who only reads never downloads them. The package exports
// these, so a bundler keeps them out of the first load.
export const EditBar = lazyPart(async () => (await import("./EditBar")).EditBar);
const UnsavedBar = lazyPart(async () => (await import("./EditBar")).UnsavedBar);
export const ReviewPanel = lazyPart(async () => (await import("./ReviewPanel")).ReviewPanel);
export const StepsPanel = lazyPart(async () => (await import("./StepsPanel")).StepsPanel);
const BrokenDraft = lazyPart(async () => (await import("./BrokenDraft")).BrokenDraft);
const FiltersPanel = lazyPart(async () => (await import("./FiltersPanel")).FiltersPanel);
const AddPanel = lazyPart(async () => (await import("./AddPanel")).AddPanel);
export const HistoryPanel = lazyPart(async () => (await import("./History")).HistoryPanel);
export const VersionBar = lazyPart(async () => (await import("./History")).VersionBar);

/** The notice after a publish; its Undo restores the version before as the next one. */
function Published({ board, props }: { board: Board; props: DashboardProps }) {
	const { client } = useDashboards();
	const write = useWriteRetry();
	const { notice } = board;
	if (notice === undefined) return null;
	const undo = () => {
		const restored = notice.version - 1;
		const body = { dashboardId: props.id, version: restored, requestId: crypto.randomUUID() };
		write.start(async () => {
			const made = await client.restore(body);
			board.setNotice({ version: made.version, restored });
			board.refresh();
			props.onRestore?.({ version: made.version, restored });
		});
	};
	return (
		<PublishedNotice
			published={notice}
			error={write.error}
			busy={write.busy}
			retrying={write.retry === true}
			// A draft since has an Undo of its own.
			canUndo={
				board.canEdit &&
				notice.version > 1 &&
				!("restored" in notice) &&
				board.edit.draft === undefined
			}
			onUndo={write.retry === true ? write.retryWrite : undo}
			onHistory={board.panels.openHistory}
			onDismiss={() => {
				board.setNotice(undefined);
			}}
		/>
	);
}

/** The bar over a draft shown as its readers will see it: only the way back to editing. */
function PreviewBar({ onBack }: { onBack: () => void }) {
	const { messages } = useDashboards();
	return (
		<div className="dd-draft-bar" role="toolbar" aria-label={messages.previewDraft}>
			<span className="dd-draft-who">{messages.previewDraft}</span>
			<button type="button" className="dd-button dd-primary" onClick={onBack}>
				{messages.keepEditing}
			</button>
		</div>
	);
}

/** A built-in's code document would come back, so only a dashboard made here can be deleted. */
const isDeletable = (board: Board, id: string) =>
	board.canManage && board.version > 0 && !id.startsWith("default:");

type SideProps = { board: Board; props: DashboardProps } & Pick<
	AddWidgetProps,
	"onAdd" | "onPlace"
>;

/** The bar over a draft: a host's own header says what editing is at, so only what needs an answer. */
function DraftBar({ board, props }: { board: Board; props: DashboardProps }) {
	const { client } = useDashboards();
	const { edit, panels, preview } = board;
	if (edit.draft === undefined) return null;
	if (typeof props.header === "function") return <UnsavedBar edit={edit} />;
	if (preview.on)
		return (
			<PreviewBar
				onBack={() => {
					preview.set(false);
				}}
			/>
		);
	return (
		<EditBar
			edit={edit}
			doc={board.shown?.doc ?? edit.draft.doc}
			firstPublish={board.version === 0}
			unpublished={board.unpublished}
			deletable={client.archive !== undefined && isDeletable(board, props.id)}
			onReview={panels.openReview}
			tab={board.shown?.arrangeable === true ? board.shown.tab : undefined}
			opens={{
				onSteps: panels.openSteps,
				onFilters: props.filterBar === false ? undefined : panels.openFilters,
				onPreview: () => {
					preview.set(true);
				},
			}}
		/>
	);
}

/** The bars over the canvas: the publish notice, the edit bar, an earlier version's bar. */
export function Bars({ board, props }: { board: Board; props: DashboardProps }) {
	const { panels } = board;
	return (
		<>
			<Published board={board} props={props} />
			<DraftBar board={board} props={props} />
			{panels.previewing === undefined ? null : (
				<VersionBar
					key={panels.previewing}
					dashboardId={props.id}
					version={panels.previewing}
					current={board.version}
					title={board.doc?.meta.title ?? ""}
					canRestore={board.canEdit}
					onBack={() => {
						panels.setPreviewing(undefined);
					}}
					onRestored={(made) => {
						const restored = panels.previewing ?? made - 1;
						board.setNotice({ version: made, restored });
						panels.close();
						board.refresh();
						props.onRestore?.({ version: made, restored });
					}}
					onCopied={props.onCopied}
				/>
			)}
		</>
	);
}

/** A panel of the draft: its review, what can be added, its steps, or its filters. */
function DraftSide(
	a: SideProps & { draft: DraftResponse; panel: Exclude<Board["panels"]["panel"], undefined> },
) {
	const { board, draft } = a;
	const { panels, review, edit } = board;
	const { close } = panels;
	const Add = a.props.addWidget ?? AddPanel;
	switch (a.panel) {
		case "review":
			return <ReviewPanel review={review} edit={edit} onClose={close} onPoint={panels.setPoint} />;
		case "add":
			return <Add onAdd={a.onAdd} onPlace={a.onPlace} onClose={close} />;
		case "steps":
			return <StepsPanel edit={edit} doc={draft.doc} onClose={close} />;
		case "filters":
			return <FiltersPanel edit={edit} doc={draft.doc} onClose={close} />;
		case "history":
			return null;
	}
}

/** The side panel: the review, the history timeline, or the drill open; a panel in the host's own where it lends one. */
export function Side(a: SideProps) {
	const { panelIn } = a.props;
	const { panel } = a.board.panels;
	if (panelIn === undefined || panel === undefined || a.board.edit.unreadable)
		return <OpenSide {...a} />;
	return (
		<Hosted into={panelIn}>
			<OpenSide {...a} />
		</Hosted>
	);
}

function OpenSide(a: SideProps) {
	const { board, props } = a;
	const { panels, edit } = board;
	if (edit.unreadable)
		return (
			<BrokenDraft dashboardId={props.id} board={board} edit={edit} onCopied={props.onCopied} />
		);
	if (edit.draft !== undefined && panels.panel !== undefined && panels.panel !== "history")
		return <DraftSide {...a} draft={edit.draft} panel={panels.panel} />;
	if (panels.panel === "history")
		return (
			<HistoryPanel
				dashboardId={props.id}
				current={board.version}
				selected={panels.previewing}
				onSelect={board.canEdit ? panels.setPreviewing : undefined}
				onClose={panels.close}
			/>
		);
	// Share is behind the drill's modal while it is open, so the modal offers the same link: not
	// for a dashboard no one else can open yet, which has no Share either.
	const link = board.unpublished ? undefined : () => linkTo(board.view.current, props.linkFor);
	return (
		<OwnCache key={board.tiles.drillRevision}>
			<DrillSide board={board} props={props} link={link} />
		</OwnCache>
	);
}
