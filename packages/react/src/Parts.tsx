import { useDashboards } from "./context";
import type { DashboardProps } from "./Dashboard";
import { EditBar } from "./EditBar";
import { HistoryPanel, VersionBar } from "./History";
import { PublishedNotice } from "./Notice";
import { ProposalBar } from "./Proposals";
import { ReviewPanel } from "./ReviewPanel";
import type { Board } from "./useBoard";

/** The notice after a publish; its Undo restores the version before as the next one. */
function Published({ board, props }: { board: Board; props: DashboardProps }) {
	const { client } = useDashboards();
	const { notice } = board;
	if (notice === undefined) return null;
	const undo = async () => {
		await client.restore({
			dashboardId: props.id,
			version: notice.version - 1,
			requestId: crypto.randomUUID(),
		});
		board.setNotice(undefined);
		board.refresh();
	};
	return (
		<PublishedNotice
			published={notice}
			canUndo={board.canEdit && notice.version > 1}
			onUndo={() => void undo()}
			onHistory={board.panels.openHistory}
			onDismiss={() => {
				board.setNotice(undefined);
			}}
		/>
	);
}

/** The bars over the canvas: the publish notice, the edit bar or a proposal, an earlier version's bar. */
export function Bars({ board, props }: { board: Board; props: DashboardProps }) {
	const { edit, panels } = board;
	return (
		<>
			<Published board={board} props={props} />
			{edit.draft === undefined ? (
				<ProposalBar
					dashboardId={props.id}
					enabled={board.canEdit}
					onAdopted={(draft) => {
						edit.replace(draft);
						panels.openReview();
					}}
				/>
			) : (
				<EditBar
					edit={edit}
					doc={board.shown?.doc ?? edit.draft.doc}
					canPublish={board.canPublish}
					onReview={panels.openReview}
				/>
			)}
			{panels.previewing === undefined ? null : (
				<VersionBar
					dashboardId={props.id}
					version={panels.previewing}
					current={board.version}
					title={board.doc?.meta.title ?? ""}
					canRestore={board.canEdit}
					onBack={() => {
						panels.setPreviewing(undefined);
					}}
					onRestored={() => {
						panels.close();
						board.refresh();
					}}
					onCopied={props.onCopied}
				/>
			)}
		</>
	);
}

/** The side panel: the review, or the history timeline. */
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
				onSelect={panels.setPreviewing}
				onClose={panels.close}
			/>
		);
	return null;
}
