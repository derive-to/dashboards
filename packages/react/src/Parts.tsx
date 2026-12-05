import { SWRConfig } from "swr";
import { ownCache, useDashboards } from "./context";
import type { DashboardProps } from "./Dashboard";
import { DrillSide } from "./drill/board";
import { lazyPart } from "./lazy";
import { PublishedNotice } from "./Notice";
import type { Board } from "./useBoard";
import { linkTo } from "./view";
import { useWriteRetry } from "./write-retry";

// The parts an editor opens: a viewer who only reads never downloads them. The package exports
// these, so a bundler keeps them out of the first load.
export const EditBar = lazyPart(async () => (await import("./EditBar")).EditBar);
export const ReviewPanel = lazyPart(async () => (await import("./ReviewPanel")).ReviewPanel);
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
		});
	};
	return (
		<PublishedNotice
			published={notice}
			error={write.error}
			busy={write.busy}
			retrying={write.retry === true}
			canUndo={board.canEdit && notice.version > 1 && !("restored" in notice)}
			onUndo={write.retry === true ? write.retryWrite : undo}
			onHistory={board.panels.openHistory}
			onDismiss={() => {
				board.setNotice(undefined);
			}}
		/>
	);
}

/** The bars over the canvas: the publish notice, the edit bar, an earlier version's bar. */
export function Bars({ board, props }: { board: Board; props: DashboardProps }) {
	const { client } = useDashboards();
	const { edit, panels } = board;
	// A built-in's code document would come back, so only a dashboard made here can be deleted.
	const deletable =
		board.canManage &&
		board.version > 0 &&
		!props.id.startsWith("default:") &&
		client.archiveDashboard !== undefined;
	return (
		<>
			<Published board={board} props={props} />
			{edit.draft === undefined ? null : (
				<EditBar
					edit={edit}
					doc={board.shown?.doc ?? edit.draft.doc}
					firstPublish={board.version === 0}
					unpublished={board.unpublished}
					deletable={deletable}
					onReview={panels.openReview}
				/>
			)}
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
						board.setNotice({ version: made, restored: panels.previewing ?? made - 1 });
						panels.close();
						board.refresh();
					}}
					onCopied={props.onCopied}
				/>
			)}
		</>
	);
}

/** The side panel: the review, the history timeline, or the drill open. */
export function Side({ board, props }: { board: Board; props: DashboardProps }) {
	const { panels, review, edit } = board;
	if (panels.panel === "review")
		return (
			<ReviewPanel review={review} edit={edit} onClose={panels.close} onPoint={panels.setPoint} />
		);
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
		<SWRConfig key={board.tiles.drillRevision} value={ownCache}>
			<DrillSide board={board} props={props} link={link} />
		</SWRConfig>
	);
}
