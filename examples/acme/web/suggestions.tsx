import "./suggestions.css";
import type { DraftResponse, MetaResponse } from "derive-dashboards/core";
import { parseCommands } from "derive-dashboards/core/schema";
import { createDashboardsClient } from "derive-dashboards/react";
import { useEffect, useRef, useState } from "react";
import { type Addition, PROPOSAL_VIEWER } from "../src/suggestion-contract.ts";
import {
	addSuggestion,
	retryable,
	type SuggestionWrite,
	suggestWrite,
} from "./suggestion-write.ts";

type Proposal = { additions: Addition[]; model: MetaResponse };
type Target = { draft?: DraftResponse };

function message(failure: unknown) {
	return failure instanceof Error && !(failure instanceof TypeError)
		? failure.message
		: "The server didn’t confirm the request. Try again.";
}

function ProposalCards({ proposal }: { proposal: Proposal }) {
	return (
		<ul className="acme-proposal-cards">
			{proposal.additions.map(({ widget }, i) => {
				const query = widget.queries.main;
				const source = proposal.model.sources.find((entry) => entry.name === query?.source);
				const label = (id: string) =>
					[...(source?.measures ?? []), ...(source?.dimensions ?? [])].find((m) => m.id === id)
						?.label ?? id;
				const measures =
					query?.kind === "aggregate"
						? query.measures.map((m) => label(m.measure)).join(", ")
						: source?.label;
				const groups =
					query?.kind === "aggregate"
						? query.dimensions?.map((m) => label(m.member)).join(", ")
						: undefined;
				return (
					<li key={i}>
						<div className="acme-chart-icon" aria-hidden="true">
							<i />
							<i />
							<i />
						</div>
						<div>
							<strong>{widget.title}</strong>
							<p>
								{source?.label ?? query?.source} · {widget.kind}
							</p>
							<dl>
								{measures ? (
									<div>
										<dt>Measure</dt>
										<dd>{measures}</dd>
									</div>
								) : null}
								{groups ? (
									<div>
										<dt>Group by</dt>
										<dd>{groups}</dd>
									</div>
								) : null}
								{query?.filters === undefined ? null : (
									<div>
										<dt>Filters</dt>
										<dd>Included</dd>
									</div>
								)}
							</dl>
						</div>
					</li>
				);
			})}
		</ul>
	);
}

async function generate(prompt: string, viewer: string, signal: AbortSignal): Promise<Proposal> {
	const response = await fetch("/api/acme/suggest", {
		method: "POST",
		headers: { "Content-Type": "application/json", [PROPOSAL_VIEWER]: viewer },
		body: JSON.stringify({ prompt }),
		signal,
	});
	// This is Acme's same-origin response. The server checks the proposal with the command schema.
	const body = (await response.json()) as {
		commands?: unknown;
		model?: MetaResponse;
		message?: string;
	};
	if (!response.ok) throw new Error(body.message ?? "The sample suggestions are unavailable.");
	const checked = parseCommands(body.commands);
	if (!checked.ok || body.model === undefined)
		throw new Error("The suggestion could not be opened.");
	const additions = checked.commands.filter(
		(command): command is Addition => command.type === "widget.add",
	);
	if (additions.length !== checked.commands.length)
		throw new Error("The suggestion could not be opened.");
	return { additions, model: body.model };
}

function supportsGeneration(
	schemas: Awaited<ReturnType<ReturnType<typeof createDashboardsClient>["schemas"]>>,
) {
	const fields = schemas.bodies["/dashboards/draft/apply"]?.["properties"];
	return typeof fields === "object" && fields !== null && "expectedGeneration" in fields;
}

function SuggestDialog({
	viewer,
	dashboardId,
	onSaved,
	onClose,
}: {
	viewer: string;
	dashboardId: string;
	onSaved: (id: string) => void;
	onClose: () => void;
}) {
	const [client] = useState(() =>
		createDashboardsClient({ headers: () => ({ [PROPOSAL_VIEWER]: viewer }) }),
	);
	const dialog = useRef<HTMLDialogElement>(null);
	const task = useRef<AbortController | undefined>(undefined);
	const [target, setTarget] = useState<Target>();
	const [prompt, setPrompt] = useState("");
	const [title, setTitle] = useState("Task overview");
	const [proposal, setProposal] = useState<Proposal>();
	const [pending, setPending] = useState<SuggestionWrite>();
	const [busy, setBusy] = useState<"open" | "generate" | "save">();
	const [error, setError] = useState<string>();
	const [canRetry, setCanRetry] = useState(false);

	const resultHeading = useRef<HTMLHeadingElement>(null);
	const promptField = useRef<HTMLTextAreaElement>(null);
	useEffect(() => {
		dialog.current?.showModal();
		return () => task.current?.abort();
	}, []);
	useEffect(() => {
		if (proposal !== undefined) resultHeading.current?.focus();
		else if (target !== undefined) promptField.current?.focus();
	}, [proposal, target]);

	const run = async (
		action: NonNullable<typeof busy>,
		work: (signal: AbortSignal) => Promise<void>,
	) => {
		if (task.current !== undefined) return;
		const controller = new AbortController();
		task.current = controller;
		setBusy(action);
		setError(undefined);
		try {
			await work(controller.signal);
		} catch (failure) {
			if (!controller.signal.aborted) setError(message(failure));
		} finally {
			task.current = undefined;
			if (!controller.signal.aborted) setBusy(undefined);
		}
	};

	const openDraft = () =>
		run("open", async () => {
			setTarget({ draft: await client.startDraft(dashboardId) });
		});
	const propose = () =>
		run("generate", async (signal) => {
			const result = await generate(prompt.trim(), viewer, signal);
			if (!signal.aborted) setProposal(result);
		});
	const save = (write: SuggestionWrite) =>
		run("save", async () => {
			setPending(write);
			try {
				const added = await addSuggestion(client, write);
				onSaved(added.draft.dashboardId);
			} catch (failure) {
				setCanRetry(retryable(failure));
				throw failure;
			}
		});
	const reset = () => {
		setProposal(undefined);
		setTarget(undefined);
		setPending(undefined);
		setError(undefined);
		setCanRetry(false);
	};
	return (
		<dialog
			ref={dialog}
			className="acme-suggest-dialog"
			aria-labelledby="suggest-heading"
			onCancel={(event) => {
				event.preventDefault();
				if (busy !== "save") onClose();
			}}
		>
			<header className="acme-suggest-header">
				<div>
					<p>Acme Tasks · sample suggestions</p>
					<h2 id="suggest-heading">Plan a dashboard</h2>
				</div>
				<button
					type="button"
					className="dd-button dd-quiet"
					onClick={onClose}
					disabled={busy === "save"}
					aria-label="Close suggestions"
				>
					×
				</button>
			</header>
			<div className="acme-suggest-body">
				{target === undefined ? (
					<div className="acme-suggest-targets">
						<button
							type="button"
							className="dd-button"
							disabled={busy !== undefined}
							onClick={() => {
								setTarget({});
								setError(undefined);
							}}
						>
							<b>Start a new dashboard</b>
							<span>Review a suggestion before creating a draft.</span>
						</button>
						<button
							type="button"
							className="dd-button"
							disabled={busy !== undefined}
							onClick={() => void openDraft()}
						>
							<b>Open my draft</b>
							<span>Suggest widgets for the dashboard you have open.</span>
						</button>
					</div>
				) : (
					<p className="acme-suggest-destination">
						For <strong>{target.draft?.doc.meta.title ?? "a new dashboard"}</strong>
					</p>
				)}
				{target !== undefined && proposal === undefined ? (
					<form
						onSubmit={(event) => {
							event.preventDefault();
							void propose();
						}}
					>
						<label htmlFor="suggest-prompt">What would you like to see?</label>
						<textarea
							id="suggest-prompt"
							ref={promptField}
							value={prompt}
							rows={3}
							maxLength={500}
							placeholder="Show tasks by priority"
							disabled={busy !== undefined}
							onChange={(event) => setPrompt(event.target.value)}
						/>
						<div className="acme-suggest-actions">
							<button
								type="button"
								className="dd-button dd-quiet"
								disabled={busy !== undefined}
								onClick={reset}
							>
								Change destination
							</button>
							<button
								type="submit"
								className="dd-button dd-primary"
								disabled={busy !== undefined || prompt.trim() === ""}
							>
								Preview suggestion
							</button>
						</div>
					</form>
				) : null}
				{proposal !== undefined ? (
					<>
						<h3 tabIndex={-1} ref={resultHeading}>
							Suggested widgets <span>Unsaved</span>
						</h3>
						<ProposalCards proposal={proposal} />
						{target?.draft === undefined ? (
							<label className="acme-suggest-title">
								Dashboard name
								<input
									value={title}
									maxLength={120}
									disabled={pending !== undefined}
									onChange={(event) => setTitle(event.target.value)}
								/>
							</label>
						) : null}
						<p className="acme-suggest-note">
							After you add these widgets, edit them in the visual builder and publish when you’re
							ready.
						</p>
						<div className="acme-suggest-actions">
							{pending?.draft !== undefined && busy === undefined ? (
								<button
									type="button"
									className="dd-button dd-quiet"
									onClick={() => {
										const draft = pending.draft;
										if (draft !== undefined) onSaved(draft.dashboardId);
									}}
								>
									Open my draft
								</button>
							) : null}
							<button
								type="button"
								className="dd-button dd-quiet"
								disabled={busy === "save"}
								onClick={reset}
							>
								{pending !== undefined && !canRetry
									? "Start a fresh suggestion"
									: "Dismiss suggestion"}
							</button>
							{pending === undefined || canRetry ? (
								<button
									type="button"
									className="dd-button dd-primary"
									disabled={busy !== undefined || title.trim() === ""}
									onClick={() =>
										void save(
											pending ?? suggestWrite(title.trim(), proposal.additions, target?.draft),
										)
									}
								>
									{pending !== undefined
										? "Retry save"
										: target?.draft === undefined
											? "Create and add widgets"
											: "Add to my draft"}
								</button>
							) : null}
						</div>
					</>
				) : null}
				{busy === undefined ? null : (
					<p className="acme-suggest-note" role="status">
						{busy === "save"
							? "Saving to your draft…"
							: busy === "open"
								? "Opening your draft…"
								: "Preparing a suggestion…"}
					</p>
				)}
				{error === undefined ? null : (
					<p className="acme-suggest-error" role="alert">
						{error}
					</p>
				)}
			</div>
		</dialog>
	);
}

export function Suggestions({
	viewer,
	dashboardId,
	onSaved,
}: {
	viewer: string;
	dashboardId: string;
	onSaved: (id: string) => void;
}) {
	const [allowed, setAllowed] = useState(false);
	const [open, setOpen] = useState(false);
	const trigger = useRef<HTMLButtonElement>(null);
	useEffect(() => {
		let current = true;
		const client = createDashboardsClient({ headers: () => ({ [PROPOSAL_VIEWER]: viewer }) });
		void Promise.all([client.listDashboards(), client.schemas(), fetch("/api/acme/suggest")])
			.then(([list, schemas, feature]) => {
				if (current)
					setAllowed(
						feature.status === 204 &&
							list.can.create &&
							supportsGeneration(schemas) &&
							schemas.rendererKinds !== undefined,
					);
			})
			.catch(() => undefined);
		return () => {
			current = false;
		};
	}, [viewer]);
	if (!allowed) return null;
	return (
		<div className="acme-suggest-entry">
			<button
				ref={trigger}
				type="button"
				className="dd-button dd-quiet"
				onClick={() => setOpen(true)}
			>
				Suggest widgets
			</button>
			{open ? (
				<SuggestDialog
					viewer={viewer}
					dashboardId={dashboardId}
					onSaved={onSaved}
					onClose={() => {
						setOpen(false);
						requestAnimationFrame(() => trigger.current?.focus());
					}}
				/>
			) : null}
		</div>
	);
}
