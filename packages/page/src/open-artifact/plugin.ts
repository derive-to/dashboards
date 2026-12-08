// The open-artifact plugin itself, built from the kit's own parts and the page script it is
// given: `dataPages` (index.ts) gives it this package's script; a test gives it a stand-in.

import { answerPage } from "../fill/answer";
import type { Ask } from "../fill/ask";
import { checkPage } from "../fill/check";
import { readPage } from "../fill/html";
import { issueLine, refuses } from "../fill/issues";
import { LIVE_SCRIPT, TOOL } from "./live-script";
import { scriptTag, servedPage } from "./serve";

/** Who acts on an artifact, as open-artifact names them: the id the host gave the person. */
export type ArtifactActor = { readonly id: string };

export type DataPagesOptions = {
	/**
	 * One call to the dashboards endpoint as whoever acts on the artifact: its publisher, whose
	 * page is checked as them, or, on a live page, its reader. `null` is a reader who is not
	 * signed in. Throw for someone the endpoint has no viewer for: they are told so.
	 *
	 *     ask: (actor) => (path, body) => dashboards.call(path, { body, viewer: viewerOf(actor) })
	 */
	ask: (actor: ArtifactActor | null) => Ask;
	/**
	 * Whether a page whose elements hold no answers asks for them as it opens, as whoever opens
	 * it: each reader then sees what they may read, read now. Off by default, when such a page
	 * says it has no data yet and a report is a filled page, the same for everyone.
	 */
	live?: boolean;
	/** Where answers are read from, as a live page says it under each chart; a name or a URL. */
	endpoint?: string;
};

/**
 * The parts of `@aniraga/open-artifact-server` the plugin is built with. Pass the module:
 *
 *     import * as kit from "@aniraga/open-artifact-server";
 *     plugins: [...kit.starterKit(), dataPages(kit, { ask })]
 */
export type ArtifactKit<Plugin> = {
	definePlugin: (plugin: never) => Plugin;
	z: { object: (shape: never) => unknown; unknown: () => unknown };
	HttpError: new (status: never, message: string) => Error;
};

/** The page script, as the plugin hands it to the kit: read when the plugin is made. */
export type PageScript = { script: () => string };

/** Whether a page may hold a data element: one that does not is left alone, unparsed. */
const HOLDS_DATA = /<dd-(?:chart|value)/iu;

/** The most problems a refused version names: the rest are counted. */
const NAMED = 5;

const INSTRUCTIONS = (live: boolean) =>
	[
		"Data pages (derive-dashboards): an artifact can hold charts and numbers that are real answers from this app's dashboards endpoint.",
		'A chart is <dd-chart id="..."> holding one <script type="application/json" data-dd="widget"> with a dashboard widget (kind, title, queries); a number in a sentence is <dd-value id="..."> holding a number widget. Give each an id that never changes.',
		"Add no script tag for them: the page script is loaded for you, into any page whose source holds one of the two elements.",
		"Publishing checks every widget and query against the endpoint as you, and refuses the version with each problem named by its element and path. Fix what it names and publish again.",
		live
			? "An element with no answer inside reads its answer as the page opens, as whoever opens it. Write the widgets and publish; do not fill the page."
			: "Fill the page before you publish it (`derive-dashboards page fill --runtime none`): an element with no answer inside says it has no data yet. Everyone who may open the artifact sees the filled numbers.",
		"The format in full is the data-page skill in the derive-dashboards package (dist/skills/data-page/SKILL.md).",
	].join(" ");

/** What an error says, for the person or agent it is carried to. */
const said = (problem: unknown) => (problem instanceof Error ? problem.message : String(problem));

/** `dataPages` with the page script it loads given. */
export function dataPagesWith<Plugin>(
	kit: ArtifactKit<Plugin>,
	options: DataPagesOptions,
	library: PageScript,
): Plugin {
	const live = options.live === true;
	const scripts = live ? [LIVE_SCRIPT, library.script()] : [library.script()];
	const tags = scripts.map((code) => scriptTag(code)).join("");
	const from = options.endpoint === undefined ? {} : { endpoint: options.endpoint };
	/** The host's `ask` for an actor; where it throws, every call it would have made is refused the same. */
	const askAs = (actor: ArtifactActor | null): Ask => {
		try {
			return options.ask(actor);
		} catch (refused) {
			const problem = refused instanceof Error ? refused : new Error(said(refused));
			return () => Promise.reject(problem);
		}
	};
	const refuse = (status: 400 | 422, message: string) =>
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the kit's own status type; 400 and 422 are two of its values
		new kit.HttpError(status as never, message);
	const answers = {
		name: TOOL,
		description:
			"The answers a data page's charts and numbers ask for as it opens, read from the dashboards endpoint as whoever is viewing.",
		visibility: ["app"],
		access: "view",
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the kit's own schema type, built by the kit's own library
		input: kit.z.object({ questions: kit.z.unknown() } as never),
		run: async (args: { questions?: unknown }, scope: { actor: ArtifactActor | null }) => {
			try {
				return { answers: await answerPage(args.questions, askAs(scope.actor), from) };
			} catch (problem) {
				// A question of the wrong shape: said to the page, which says it in each chart.
				throw refuse(400, said(problem));
			}
		},
	};
	const plugin = {
		id: "derive-dashboards:data-pages",
		features: ["components"],
		instructions: INSTRUCTIONS(live),
		// The page script goes into a page that has a data element, as it is served, and into no
		// other: a `sandbox` script would be written into every artifact the server holds.
		servePage: (html: string) => servedPage(html, tags),
		setup: () => ({
			tools: live ? [answers] : [],
			before: {
				"version.publish": async ({ html, actor }: { html: string; actor: ArtifactActor }) => {
					if (!HOLDS_DATA.test(html)) return;
					const errors = (await checkPage(html, askAs(actor))).filter((i) => refuses([i]));
					if (errors.length === 0) return;
					const more = errors.length - NAMED;
					const rest = more > 0 ? ` And ${String(more)} more.` : "";
					throw refuse(
						422,
						`This data page did not pass its check. ${errors
							.slice(0, NAMED)
							.map((issue) => issueLine(issue))
							.join(". ")}.${rest}`,
					);
				},
				"version.export": ({ html }: { html: string }) => {
					if (!live || !HOLDS_DATA.test(html)) return;
					if (readPage(html).elements.every((e) => e.answer !== undefined)) return;
					throw refuse(
						422,
						"This version reads its numbers as it opens, so a saved copy would hold none. Publish a filled version (derive-dashboards page fill), then export that.",
					);
				},
			},
		}),
	};
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the kit's plugin type is the kit's to name; a test builds a real server with this to hold the shape
	return kit.definePlugin(plugin as never);
}
