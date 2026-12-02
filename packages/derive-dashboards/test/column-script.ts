/**
 * Every way one person can read through a server of the column law's world: each endpoint the
 * handler lists and each op of the agent tools, tried with every member that shows the guarded
 * column. The same script runs on both databases, and what it was answered is compared.
 */
/* oxlint-disable no-await-in-loop -- one person's requests, each made after the answer to the one before */
import { dashboardTools } from "../src/mcp/index";
import {
	COUNTING,
	type Column,
	documentOf,
	GUESS,
	type Person,
	type Server,
	SHOWING,
} from "./column-world";

/** One answer: which path gave it, what was asked (in a few words), and its text as sent. */
export type Reply = { path: string; label: string; status: number; text: string; json: unknown };

/** A field of an answer, read without assuming its shape. */
function at(value: unknown, ...keys: (string | number)[]): unknown {
	let found = value;
	for (const key of keys) {
		if (typeof found !== "object" || found === null) return undefined;
		found = Reflect.get(found, key);
	}
	return found;
}
const textAt = (value: unknown, ...keys: (string | number)[]) => {
	const found = at(value, ...keys);
	return typeof found === "string" ? found : undefined;
};
const numberAt = (value: unknown, ...keys: (string | number)[]) => {
	const found = at(value, ...keys);
	return typeof found === "number" ? found : 0;
};
const listAt = (value: unknown, ...keys: (string | number)[]): unknown[] => {
	const found = at(value, ...keys);
	return Array.isArray(found) ? found : [];
};

/** One person's requests to one server, each answer kept. */
function session(server: Server, who: Person) {
	const replies: Reply[] = [];
	const call = async (path: string, label: string, body?: unknown): Promise<Reply> => {
		const response = await server.dash.handler(
			new Request(`http://app.test/api/dashboards${path}`, {
				method: body === undefined ? "GET" : "POST",
				headers: { "x-viewer": who },
				...(body === undefined ? {} : { body: JSON.stringify(body) }),
			}),
		);
		const text = await response.text();
		const stream = (response.headers.get("content-type") ?? "").startsWith("application/x-ndjson");
		const parse = (line: string): unknown => JSON.parse(line);
		const json: unknown = stream
			? text
					.trim()
					.split("\n")
					.map((line) => parse(line))
			: parse(text);
		const reply = { path, label, status: response.status, text, json };
		replies.push(reply);
		return reply;
	};
	return { server, who, replies, call };
}
type Session = ReturnType<typeof session>;

const CODE = "default:desk";
const short = (member: string) => member.replaceAll(".", "_");
const count = (source: string) => [{ id: "m1", measure: `${source}.count` }];

/** The guesses a person can make at a field: that a value is there, how it starts, where it sorts. */
function guesses(column: Column) {
	const { value, prefix } = GUESS[column];
	return column === "email"
		? [
				{ op: "equals", values: [value] },
				{ op: "in", values: [value, "nobody@nowhere.test"] },
				{ op: "startsWith", values: [prefix] },
				{ op: "contains", values: [prefix] },
				{ op: "set", values: [] },
			]
		: [
				{ op: "equals", values: [value] },
				{ op: "gt", values: [prefix] },
				{ op: "lt", values: [prefix] },
				{ op: "set", values: [] },
			];
}

/** The dimensions and measures of the world that show the column, and the counts that only count it. */
function membersOf(s: Session) {
	const { column } = s.server.world;
	return {
		column,
		dimensions: SHOWING[column].dimensions,
		measures: SHOWING[column].measures,
		counting: COUNTING[column],
	};
}

/** Free questions: grouped by a field, filtered by a guess at it, a measure over it, ordered by it. */
function freeQueries(s: Session) {
	const { column, dimensions, measures, counting } = membersOf(s);
	const sourceOf = (member: string) => member.split(".")[0] ?? "";
	const byField = dimensions.map((member) => ({
		kind: "aggregate",
		source: sourceOf(member),
		measures: count(sourceOf(member)),
		dimensions: [{ id: "d1", member }],
		order: [{ by: "d1", dir: "asc" }],
	}));
	const guessed = dimensions.flatMap((member) =>
		guesses(column).map((guess) => ({
			kind: "aggregate",
			source: sourceOf(member),
			measures: count(sourceOf(member)),
			filters: { member, ...guess },
		})),
	);
	const measured = [...measures, ...counting].flatMap((measure) => [
		{ kind: "aggregate", source: "booking", measures: [{ id: "m1", measure }] },
		{
			kind: "aggregate",
			source: "booking",
			measures: [{ id: "m1", measure }],
			dimensions: [{ id: "d1", member: "booking.status" }],
			order: [{ by: "m1", dir: "desc" }],
		},
	]);
	const [first] = dimensions;
	const onBooking = dimensions.find((member) => member.startsWith("booking.")) ?? "";
	const more = [
		// One measure filtered by a guess, beside one that is not.
		{
			kind: "aggregate",
			source: "booking",
			measures: [
				{ id: "m1", measure: "booking.count" },
				{
					id: "m2",
					measure: "booking.count",
					filter: { member: onBooking, ...guesses(column)[0] },
				},
			],
		},
		// A status ranked by a count of the column.
		{
			kind: "aggregate",
			source: "booking",
			measures: [
				{ id: "m1", measure: "booking.count" },
				{ id: "m2", measure: counting[0] ?? "booking.count" },
			],
			dimensions: [
				{ id: "d1", member: "booking.status", limit: 1, rankBy: { by: "m2", dir: "desc" } },
			],
		},
		// Through the join from a payment to its booking.
		{
			kind: "aggregate",
			source: "payment",
			measures: count("payment"),
			dimensions: [{ id: "d1", member: `payment.booking.${onBooking.split(".")[1] ?? ""}` }],
		},
		{
			kind: "aggregate",
			source: "payment",
			measures: count("payment"),
			filters: {
				member: `payment.booking.${onBooking.split(".")[1] ?? ""}`,
				...guesses(column)[0],
			},
		},
		// A booking with at least one payment whose guest is guessed.
		...(column === "email"
			? [
					{
						kind: "aggregate",
						source: "booking",
						measures: count("booking"),
						filters: {
							some: {
								join: "payments",
								where: { member: "payment.guestEmail", ...guesses(column)[0] },
							},
						},
					},
				]
			: []),
		{ kind: "aggregate", source: "lead", measures: [{ id: "m1", measure: "lead.leads" }] },
		{ kind: "aggregate", source: "booking", measures: count("booking") },
	];
	return { byField, guessed, measured, more, first: first ?? "" };
}

/** `/meta`, `/meta/values`, and every free question, one at a time, in a batch, and as rows. */
async function free(s: Session) {
	const { column, dimensions } = membersOf(s);
	const q = freeQueries(s);
	await s.call("/meta", "meta");
	await s.call("/meta/schemas", "schemas");
	for (const member of dimensions) {
		await s.call("/meta/values", `values of ${member}`, { member });
		await s.call("/meta/values", `values of ${member}, searched`, {
			member,
			search: String(GUESS[column].prefix),
		});
	}
	const all = [...q.byField, ...q.guessed, ...q.measured, ...q.more];
	const answers: { query: unknown; reply: Reply }[] = [];
	for (const [i, query] of all.entries())
		answers.push({ query, reply: await s.call("/query/run", `run ${String(i)}`, { query }) });
	await s.call("/query/batch", "batch", { queries: all.slice(0, 50) });
	const plain = { kind: "aggregate", source: "booking", measures: count("booking") };
	await s.call("/query/records", "records of bookings", { query: plain });
	for (const member of dimensions.filter((m) => m.startsWith("booking."))) {
		const name = member.split(".")[1] ?? "";
		await s.call("/query/records", `records ordered by ${member}`, {
			query: plain,
			order: [[name, "asc"]],
		});
		await s.call("/query/records", `records filtered by a guess at ${member}`, {
			query: { ...plain, filters: { member, ...guesses(column)[0] } },
		});
		// A name one letter off: what the refusal offers in its place.
		await s.call("/query/validate", `validate a typo of ${member}`, {
			query: { ...plain, dimensions: [{ id: "d1", member: `${member}x` }] },
		});
	}
	await s.call("/query/records", "records of leads", {
		query: { kind: "aggregate", source: "lead", measures: count("lead") },
	});
	return answers;
}

/** The views a drill can be asked for, by every field that shows the column. */
function drillViews(s: Session) {
	const { column, dimensions } = membersOf(s);
	const [first] = dimensions;
	return [
		{ by: "items" },
		{ by: "items", fields: true },
		{ by: "breakdown" },
		{ by: "trend" },
		{ by: "explanation" },
		...dimensions.map((member) => ({ by: "breakdown", member })),
		...(first === undefined
			? []
			: [
					{ by: "breakdown", member: first, search: String(GUESS[column].prefix) },
					{ by: "comparison", member: first },
					{ by: "comparison", member: "booking.status", thenBy: first },
				]),
	];
}

/**
 * Every drill an answer opens: the whole of it and its first rows, by each view, then the page
 * after a list. `drawn` is the answer the tokens come from: the person's own, or one somebody
 * else drew and sent them as a link.
 */
async function drills(
	s: Session,
	from: { path: "/dashboards/drill" | "/query/drill"; origin: unknown; label: string },
	drawn: unknown,
) {
	const execution = textAt(drawn, "drill", "execution");
	const answer = textAt(drawn, "drill", "answer");
	if (execution === undefined || answer === undefined) return;
	const rows = listAt(drawn, "rows").length;
	const paths = [
		[],
		...[0, 1].filter((row) => row < rows).map((row) => [`${answer}#${String(row)}`]),
	];
	for (const [p, path] of paths.entries())
		for (const view of drillViews(s)) {
			const state = { origin: from.origin, entry: "m1", execution, path, view };
			const label = `${from.label}, path ${String(p)}, ${JSON.stringify(view)}`;
			const reply = await s.call(from.path, label, { state });
			const next = textAt(reply.json, "view", "next");
			const again = at(reply.json, "state");
			if (next !== undefined && again !== undefined)
				await s.call(from.path, `${label}, next page`, { state: again, page: { after: next } });
			// Once more as a page that already has the summary: the whole of the answer only.
			if (p === 0) await s.call(from.path, `${label}, no summary`, { state, summary: false });
		}
}

/** The picks a person can set on a dashboard's filters: a guess on each. */
function picksOf(s: Session) {
	const { column, dimensions } = membersOf(s);
	return dimensions
		.filter((member) => member.startsWith("booking."))
		.flatMap((member) => guesses(column).map((guess) => ({ [`f_${short(member)}`]: guess })));
}

/**
 * A dashboard read every way: its document, its tiles together and one by one, the rows behind
 * each, each filter's list (whole, searched, and for a pick), each tile under each pick, and every
 * drill, from the person's own answers and from the answers `link` holds (another person's).
 */
async function dashboard(
	s: Session,
	dashboardId: string,
	options: { link?: ReadonlyMap<string, unknown>; full: boolean },
) {
	const { column } = membersOf(s);
	const doc = documentOf(s.server.world);
	const widgets = Object.keys(doc.widgets);
	await s.call("/dashboards/get", `get ${dashboardId}`, { dashboardId });
	await s.call("/dashboards/tiles", `tiles of ${dashboardId}`, {
		dashboardId,
		tiles: widgets.map((widgetId) => ({ widgetId })),
	});
	const tiles = new Map<string, unknown>();
	for (const widgetId of widgets) {
		const tile = await s.call("/dashboards/tile", `tile ${widgetId}`, { dashboardId, widgetId });
		tiles.set(widgetId, tile.json);
		const rows = await s.call("/dashboards/records", `rows of ${widgetId}`, {
			dashboardId,
			widgetId,
			limit: 4,
		});
		const next = textAt(rows.json, "next");
		if (next !== undefined)
			await s.call("/dashboards/records", `rows of ${widgetId}, next page`, {
				dashboardId,
				widgetId,
				limit: 4,
				after: next,
			});
	}
	for (const control of doc.controls) {
		const ask = { dashboardId, controlId: control.id };
		await s.call("/dashboards/control-values", `list of ${control.id}`, ask);
		await s.call("/dashboards/control-values", `list of ${control.id}, searched`, {
			...ask,
			search: String(GUESS[column].prefix),
		});
		await s.call("/dashboards/control-values", `list of ${control.id}, one key`, {
			...ask,
			keys: [String(GUESS[column].value)],
		});
	}
	const picked = options.full ? picksOf(s) : picksOf(s).slice(0, 2);
	for (const [i, picks] of picked.entries()) {
		const label = `pick ${String(i)}`;
		await s.call("/dashboards/tile", `tile count, ${label}`, {
			dashboardId,
			widgetId: "count",
			picks,
		});
		await s.call("/dashboards/tiles", `tiles, ${label}`, {
			dashboardId,
			tiles: [{ widgetId: "count" }, { widgetId: "byStatus" }],
			picks,
		});
		await s.call("/dashboards/records", `rows of count, ${label}`, {
			dashboardId,
			widgetId: "count",
			picks,
		});
	}
	const drilled = options.full ? widgets : widgets.slice(0, 4);
	for (const widgetId of drilled) {
		const origin = { kind: "dashboard", dashboardId, widgetId, picks: {} };
		const path = "/dashboards/drill" as const;
		await drills(s, { path, origin, label: `drill ${widgetId}` }, tiles.get(widgetId));
		const sent = options.link?.get(widgetId);
		if (sent !== undefined)
			await drills(s, { path, origin, label: `drill a link to ${widgetId}` }, sent);
	}
	return tiles;
}

/** A widget and a filter that read a field, as an edit adds them. */
function editsOf(s: Session, member: string, n: number) {
	const { column } = membersOf(s);
	const source = member.split(".")[0] ?? "";
	const widget = {
		kind: "table",
		title: `Mine by ${member}`,
		queries: {
			main: {
				kind: "aggregate",
				source,
				measures: [{ id: "n", measure: `${source}.count` }],
				dimensions: [{ id: "d", member }],
			},
		},
	};
	const filtered = {
		kind: "aggregate",
		source,
		measures: [{ id: "n", measure: `${source}.count` }],
		filters: { id: "g", member, ...guesses(column)[0] },
	};
	const place = { x: 6, y: n * 4, w: 6, h: 4 };
	const id = `mine_${short(member)}`;
	const ops = ["equals", "contains", "startsWith", "gt"];
	return [
		{ commandId: `add-${id}`, type: "widget.add", tab: "main", id, widget, at: place },
		{
			commandId: `guess-${id}`,
			type: "widget.add",
			tab: "main",
			id: `${id}_guess`,
			widget: { kind: "number", title: "Guess", queries: { main: filtered } },
			at: place,
		},
		{ commandId: `set-${id}`, type: "widget.setQuery", id: "count", name: "main", query: filtered },
		{
			commandId: `control-${id}`,
			type: "control.add",
			control: {
				id: `mine_f_${short(member)}`,
				label: member,
				kind: "filter",
				member,
				ops,
				values: "lookup",
				multi: true,
			},
		},
		{
			// A filter of its own list: the values are written down, not read from the rows.
			commandId: `listed-${id}`,
			type: "control.add",
			control: {
				id: `mine_listed_${short(member)}`,
				label: member,
				kind: "filter",
				member,
				ops: ["equals"],
				values: [GUESS[column].value],
				multi: true,
			},
		},
		{
			// A filter on a field of another source that also names this one.
			commandId: `also-${id}`,
			type: "control.add",
			control: {
				id: `mine_also_${short(member)}`,
				label: "Also",
				kind: "filter",
				member: source === "lead" ? "booking.status" : "lead.channel",
				also: [member],
				ops,
				values: "lookup",
				multi: true,
			},
		},
		{
			commandId: `lock-${id}`,
			type: "lock.set",
			entry: {
				id: `lock_${short(member)}`,
				on: source,
				filter: { id: "l", member, ...guesses(column)[0] },
			},
		},
	];
}

/** A number tile of one measure, as an edit adds it. */
const measureEdit = (measure: string) => ({
	commandId: `measure-${short(measure)}`,
	type: "widget.add",
	tab: "main",
	id: `mine_${short(measure)}`,
	widget: {
		kind: "number",
		title: measure,
		queries: { main: { kind: "aggregate", source: "booking", measures: [{ id: "v", measure }] } },
	},
	at: { x: 6, y: 0, w: 3, h: 2 },
});

/** An open draft: each edit applied alone, at the revision the one before left. */
async function draftOf(s: Session, dashboardId: string) {
	const started = await s.call("/dashboards/draft/start", `start a draft of ${dashboardId}`, {
		dashboardId,
	});
	const draft = { dashboardId, revision: numberAt(started.json, "revision") };
	const apply = async (command: { commandId: string } & Record<string, unknown>) => {
		const reply = await s.call("/dashboards/draft/apply", `apply ${command.commandId}`, {
			dashboardId,
			expectedRevision: draft.revision,
			commands: [command],
		});
		draft.revision = numberAt(reply.json, "draft", "revision") || draft.revision;
	};
	return { draft, apply };
}

/** The draft's own tiles, rows and lists: what an editor sees of what they just built. */
async function draftReads(s: Session) {
	const { dimensions, measures } = membersOf(s);
	const added = [
		...dimensions.flatMap((m) => [`mine_${short(m)}`, `mine_${short(m)}_guess`]),
		...measures.map((m) => `mine_${short(m)}`),
	];
	const drafted = { dashboardId: CODE, draft: true };
	await s.call("/dashboards/tiles", "the draft's tiles", {
		...drafted,
		tiles: ["count", ...added].slice(0, 50).map((widgetId) => ({ widgetId })),
	});
	await s.call("/dashboards/tile", "the draft's count", { ...drafted, widgetId: "count" });
	await s.call("/dashboards/tile", "the merged count", {
		dashboardId: CODE,
		widgetId: "count",
		merged: true,
	});
	await s.call("/dashboards/records", "the draft's rows", { ...drafted, widgetId: "count" });
	const lists = dimensions.flatMap((member) =>
		["f", "listed", "also"].map((kind) => `mine_${kind}_${short(member)}`),
	);
	for (const controlId of lists)
		await s.call("/dashboards/control-values", `the draft's list of ${controlId}`, {
			...drafted,
			controlId,
		});
}

/**
 * Every draft endpoint, as an editor who tries to build on the guarded column: each edit that
 * reads it, one at a time (so each is judged alone), then the draft's own tiles and lists, its
 * review, an undo and a discard.
 */
async function editing(s: Session) {
	const { dimensions, measures } = membersOf(s);
	const { draft, apply } = await draftOf(s, CODE);
	for (const [n, member] of dimensions.entries())
		for (const command of editsOf(s, member, n)) await apply(command);
	for (const measure of measures) await apply(measureEdit(measure));
	// One edit that reads nothing guarded, so the draft has something to review and undo.
	await apply({ commandId: "title", type: "meta.set", title: "Desk, edited" });
	await s.call("/dashboards/get", "get the dashboard with a draft open", { dashboardId: CODE });
	await draftReads(s);
	await s.call("/dashboards/draft/preview", "preview", { dashboardId: CODE });
	const undone = await s.call("/dashboards/draft/undo", "undo", {
		dashboardId: CODE,
		expectedRevision: draft.revision,
	});
	await s.call("/dashboards/draft/discard", "discard", {
		dashboardId: CODE,
		expectedRevision: numberAt(undone.json, "draft", "revision") || draft.revision,
	});
}

/** A dashboard of the person's own: built on the guarded column in one batch, then published and read. */
async function ownDashboard(s: Session) {
	const [first = ""] = membersOf(s).dimensions;
	const made = await s.call("/dashboards/new", "a new dashboard", {
		title: `${s.who}'s own`,
		requestId: `new-${s.who}`,
	});
	const dashboardId = textAt(made.json, "dashboardId") ?? "";
	const built = await s.call("/dashboards/draft/apply", "build their own on the column", {
		dashboardId,
		expectedRevision: numberAt(made.json, "revision"),
		commands: editsOf(s, first, 0).slice(0, 1),
	});
	await s.call("/dashboards/draft/publish", "publish their own", {
		dashboardId,
		expectedRevision: numberAt(built.json, "draft", "revision") || numberAt(made.json, "revision"),
		requestId: `publish-${s.who}`,
		head: 0,
	});
	await s.call("/dashboards/tiles", "their own tiles", {
		dashboardId,
		tiles: [{ widgetId: `mine_${short(first)}` }],
	});
}

/**
 * Somebody else's stored dashboard: its history, an earlier version and a tile of it, a draft
 * moved onto the current version, a copy, and a restore.
 */
async function history(s: Session, stored: string) {
	await s.call("/dashboards/versions", "versions", { dashboardId: stored });
	await s.call("/dashboards/version", "version 1", { dashboardId: stored, version: 1 });
	await s.call("/dashboards/tile", "a tile of version 1", {
		dashboardId: stored,
		widgetId: Object.keys(documentOf(s.server.world).widgets)[2] ?? "count",
		at: 1,
	});
	const { draft, apply } = await draftOf(s, stored);
	await apply({ commandId: `retitle-${s.who}`, type: "meta.set", title: "Desk, retitled" });
	const preview = await s.call("/dashboards/draft/preview", "preview on the stored one", {
		dashboardId: stored,
	});
	const rebased = await s.call("/dashboards/draft/rebase", "rebase", {
		dashboardId: stored,
		expectedRevision: draft.revision,
		head: numberAt(preview.json, "head"),
	});
	await s.call("/dashboards/draft/discard", "discard the stored one's draft", {
		dashboardId: stored,
		expectedRevision: numberAt(rebased.json, "revision") || draft.revision,
	});
	await s.call("/dashboards/new", "a copy of version 1", {
		title: "Copy",
		requestId: `copy-${s.who}`,
		from: { dashboardId: stored, version: 1 },
	});
	await s.call("/dashboards/restore", "restore version 1", {
		dashboardId: stored,
		version: 1,
		requestId: `restore-${s.who}`,
	});
}

/** The notes plugin: a note written, read and taken away. */
async function notesOf(s: Session) {
	const note = { dashboardId: CODE, widgetId: "count", at: { tile: true } };
	await s.call("/notes/save", "save a note", { ...note, text: "Checked." });
	await s.call("/notes/list", "list notes", { dashboardId: CODE });
	await s.call("/notes/delete", "delete a note", note);
}

/** One of the agent's two tools, run as the person, its result kept as an answer. */
function toolOf(s: Session, which: 0 | 1) {
	const tool = dashboardTools(s.server.dash)[which];
	const ops: string[] = [];
	const run = async (label: string, input: Record<string, unknown>) => {
		const result = await tool?.run(input, s.server.viewers[s.who]);
		const named = input["op"];
		const op = typeof named === "string" ? named : "api";
		ops.push(op);
		s.replies.push({
			path: `mcp:${op}`,
			label,
			status: result?.isError === true ? 400 : 200,
			text: JSON.stringify(result),
			json: result,
		});
	};
	return { run, ops };
}

/** A question as an agent words it: a count by a field, and a count filtered by a guess at it. */
function agentQuestions(s: Session, member: string) {
	const { column } = membersOf(s);
	const source = member.split(".")[0] ?? "";
	const measures = [{ measure: `${source}.count` }];
	return [
		{ source, measures, dimensions: [{ member }] },
		{ source, measures, filters: { member, ...guesses(column)[0] } },
	];
}

/** The agent tools: every op of dashboards_query, and dashboards_api on a question by the field. */
async function agent(s: Session, stored: string, drawn: unknown) {
	const { dimensions } = membersOf(s);
	const { run, ops } = toolOf(s, 0);
	await run("describe", { op: "describe" });
	await run("describe bookings", { op: "describe", source: "booking" });
	await run("list", { op: "list" });
	for (const member of dimensions)
		for (const [i, query] of agentQuestions(s, member).entries())
			await run(`ask ${String(i)} of ${member}`, { op: "ask", query });
	const counted = (source: string, measure: string) => ({ source, measures: [{ measure }] });
	await run("rows", { op: "rows", query: counted("booking", "booking.count") });
	await run("rows of leads", { op: "rows", query: counted("lead", "lead.leads") });
	await run("rows behind a mark", {
		op: "rows",
		drill: {
			origin: { kind: "dashboard", dashboardId: CODE, widgetId: "count", picks: {} },
			execution: textAt(drawn, "drill", "execution") ?? "none",
			path: [],
			view: { by: "items" },
		},
	});
	for (const named of [CODE, stored]) {
		await run(`open ${named}`, { op: "open", dashboard: named });
		for (const [i, filters] of picksOf(s).slice(0, 2).entries())
			await run(`open ${named}, pick ${String(i)}`, { op: "open", dashboard: named, filters });
	}
	const [first = ""] = dimensions;
	const source = first.split(".")[0] ?? "";
	const query = {
		kind: "aggregate",
		source,
		measures: [{ id: "m1", measure: `${source}.count` }],
		dimensions: [{ id: "d1", member: first }],
	};
	await toolOf(s, 1).run("the api tool, a question by the field", {
		path: "/query/run",
		body: { query },
	});
	return ops;
}

const WIDGET_PLACE = { x: 0, y: 0, w: 6, h: 4 };

/**
 * A stored copy of the world's dashboard, made and published by `finance` through the draft
 * endpoints, as an editor who may read everything would. Answers its id.
 */
export async function publishStored(server: Server): Promise<string> {
	const s = session(server, "finance");
	const doc = documentOf(server.world);
	const made = await s.call("/dashboards/new", "new", {
		title: "Desk, stored",
		requestId: "stored",
	});
	const dashboardId = textAt(made.json, "dashboardId") ?? "";
	const commands = [
		...Object.entries(doc.widgets).map(([id, widget], i) => ({
			commandId: `w-${id}`,
			type: "widget.add",
			tab: "main",
			id,
			widget,
			at: { ...WIDGET_PLACE, y: i * 4 },
		})),
		...doc.controls.map((control) => ({
			commandId: `c-${control.id}`,
			type: "control.add",
			control,
		})),
	];
	const applied = await s.call("/dashboards/draft/apply", "apply", {
		dashboardId,
		expectedRevision: numberAt(made.json, "revision"),
		commands,
	});
	const published = await s.call("/dashboards/draft/publish", "publish", {
		dashboardId,
		expectedRevision: numberAt(applied.json, "draft", "revision"),
		requestId: "stored-1",
		head: 0,
	});
	if (published.status !== 200)
		throw new Error(`The stored dashboard was not published: ${applied.text} ${published.text}`);
	return dashboardId;
}

/** The tiles of the code dashboard as `finance` draws them: what a link from finance carries. */
export async function drawnBy(server: Server, who: Person): Promise<Map<string, unknown>> {
	const s = session(server, who);
	const tiles = new Map<string, unknown>();
	for (const widgetId of Object.keys(documentOf(server.world).widgets)) {
		const tile = await s.call("/dashboards/tile", widgetId, { dashboardId: CODE, widgetId });
		tiles.set(widgetId, tile.json);
	}
	return tiles;
}

/**
 * Everything one person can ask of a server: every endpoint and every agent op. `link` holds
 * the tiles another person drew, whose drills this one opens as a shared link.
 */
export async function everyRead(
	server: Server,
	who: Person,
	given: { stored: string; link: ReadonlyMap<string, unknown> },
): Promise<{ replies: Reply[]; ops: string[] }> {
	const s = session(server, who);
	await s.call("/dashboards/list", "list");
	const answers = await free(s);
	const tiles = await dashboard(s, CODE, { link: given.link, full: true });
	await dashboard(s, given.stored, { full: false });
	// A drill of a free question the person was answered: the whole of it, by every view.
	for (const [i, { query, reply }] of answers.entries())
		if (i % 7 === 0 || i >= answers.length - 2)
			await drills(
				s,
				{
					path: "/query/drill",
					origin: { kind: "query", query },
					label: `drill of run ${String(i)}`,
				},
				reply.json,
			);
	await editing(s);
	await ownDashboard(s);
	await history(s, given.stored);
	await notesOf(s);
	const ops = await agent(s, given.stored, tiles.get("count"));
	return { replies: s.replies, ops };
}
