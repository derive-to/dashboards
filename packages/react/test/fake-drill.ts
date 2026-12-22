import type { DrillAnswer, DrillBody, DrillState } from "@derive-to/dashboards-core";
import { receipt } from "./fake";

/** A crumb for each selection the fake tiles seal, as a server would label it. */
const CRUMBS: Record<string, DrillAnswer["path"][number]> = {
	"status#0": { label: "Status", value: "open", kind: "group" },
	"core#0": { label: "Team", value: "Core", kind: "group" },
	"status#1": { label: "", value: null, kind: "total" },
	"num#0": { label: "", value: null, kind: "total" },
};

const ON = { ok: true } as const;

/** Items of a page: the first, with a cursor to a second. */
function items(body: DrillBody): DrillAnswer["view"] {
	const page = body.page?.after === undefined ? 1 : 2;
	const { view } = body.state;
	const search = view.by === "items" ? view.search : undefined;
	return {
		by: "items",
		source: "task",
		columns: [
			{ member: "task.title", label: "Title", type: "string" },
			{ member: "task.priority", label: "Priority", type: "string" },
			{ member: "task.createdAt", label: "Created at", type: "time" },
		],
		items:
			search === "nothing"
				? []
				: [
						{
							source: "task",
							id: `t${page}`,
							key: { id: `t${page}` },
							values: {
								"task.title": page === 1 ? "Fix login" : "Ship export",
								"task.priority": "high",
								"task.createdAt": "2026-11-03T10:00:00.000000Z",
							},
						},
					],
		...(page === 1 && search !== "nothing" ? { next: "page-2" } : {}),
		// A search for "cut" finds a list its last page says goes on past what it pages through.
		...(page === 2 && search === "cut" ? { truncated: true as const } : {}),
		sort: "records",
		title: "task.title",
		badge: { member: "task.priority" },
	};
}

/** A Breakdown by team: one bar, a selection to go deeper. */
const breakdown = (member: string): DrillAnswer["view"] => ({
	by: "breakdown",
	member,
	offered: [{ id: "task.team.name", label: "Team" }],
	drill: { answer: "core" },
	answer: {
		columns: [
			{ id: "d1", role: "dimension", label: "Team", type: "string", member },
			{ id: "m1", role: "measure", label: "Tasks", type: "int" },
		],
		rows: [["Core", { t: "int", v: "3" }]],
		status: "complete",
		receipt,
	},
});

/** The view a state asks for, as a server normalizes it: no field named means Breakdown by the first. */
function viewOf(state: DrillState): DrillState["view"] {
	if (state.view.by === "breakdown" && state.view.member === undefined)
		return state.path.length > 1 ? { by: "items" } : { by: "breakdown", member: "task.team.name" };
	return state.view;
}

/** What a server answers a drill with, for the component tests. */
export function fakeDrill(body: DrillBody, asked: DrillBody[]): Promise<DrillAnswer> {
	asked.push(body);
	const view = viewOf(body.state);
	return Promise.resolve({
		summary: {
			value: { t: "int", v: "3" },
			itemCount: { t: "int", v: "3" },
			semantics: "rows",
			can: {
				breakdown: ON,
				trend: ON,
				items: ON,
				explanation: { ok: false, code: "NOT_FORMULA", reason: "Not a formula." },
			},
			offered: [{ id: "task.team.name", label: "Team" }],
			receipt,
			noun: { one: "task", other: "tasks" },
		},
		path: body.state.path.map((s) => CRUMBS[s] ?? { label: "?", value: s }),
		state: { ...body.state, view },
		view: view.by === "breakdown" ? breakdown(view.member ?? "") : items(body),
	});
}
