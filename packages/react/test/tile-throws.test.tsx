import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	BUILTIN_RENDERERS,
	Dashboard,
	DashboardsProvider,
	ENGLISH,
	type TileError,
	type TileRenderer,
} from "../src/index";
import { TileBoundary } from "../src/tile-boundary";
import { fakeClient } from "./fake";

// A tile whose renderer throws (a host's renderer refusing an answer of a shape it does not
// draw, or failing for a reason of its own) says that it could not be drawn, in the dashboard's
// own words, in the tile's error state, the one a refused query shows; the error itself, a
// developer's words, goes to the host's onError and to the console, never to the viewer. Every
// other tile and the dashboard go on working. It tries again when what it draws changes: its
// answer, or its renderer.

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

/** What the renderer below says when it refuses. */
const REFUSAL = "answer.columns: Expected two fields to group by; the answer has Status.";

/** A chart's refusal of its input, as the charts package throws one: a developer's words, at a field. */
class ChartInputError extends Error {
	override name = "ChartInputError";
	constructor(
		readonly field: string,
		message: string,
	) {
		super(`${field}: ${message}`);
	}
}

/** What a viewer reads in place of the tile. */
const FAILED = "This tile could not be drawn.";

/** A renderer that refuses every answer, as a reader of another shape does. */
const refusing: TileRenderer = () => {
	throw new ChartInputError("answer.columns", REFUSAL);
};

/** A renderer with a fault of its own. */
const faulty: TileRenderer = () => {
	throw new TypeError("Cannot read properties of undefined (reading 'deep')");
};

/** A renderer that draws a word: the tile drew. */
const drawing: TileRenderer = () => <p>Drawn again</p>;

/** The dashboard, its table tiles drawn by the renderer given, what throws told to `onError`. */
const board = (table: TileRenderer, onError?: (failed: TileError) => void) => (
	<DashboardsProvider
		client={fakeClient([])}
		locale="en-US"
		renderers={{ ...BUILTIN_RENDERERS, table }}
		{...(onError === undefined ? {} : { onError })}
	>
		<Dashboard id="default:acme" />
	</DashboardsProvider>
);

/** The tile of a title. */
const tileOf = (title: string) => screen.getByText(title).closest(".dd-tile");

/**
 * Whether React told the console of a tile's error: React 19 logs the error itself; React 18 says
 * which component threw ("The above error occurred in …") and reports the error as uncaught in a
 * browser, which this test's page does not record.
 */
const consoleTold = (calls: readonly (readonly unknown[])[], error: unknown) =>
	calls
		.flat()
		.some(
			(said) =>
				said === error || (typeof said === "string" && said.startsWith("The above error occurred")),
		);

describe("a tile whose renderer throws", () => {
	it.each([
		["a reader refusing an answer of another shape", refusing],
		["a fault of its own", faulty],
	])(
		"from %s, says it could not be drawn in the dashboard's words, gives the error to the host and the console, and the other tiles still draw",
		async (_case, table) => {
			const logged = vi.spyOn(console, "error").mockImplementation(() => {});
			const told: TileError[] = [];
			render(
				board(table, (failed) => {
					told.push(failed);
				}),
			);
			const said = await screen.findByText(FAILED);
			expect(said.closest(".dd-tile")).toBe(tileOf("By status"));
			expect(said.closest(".dd-tile")?.textContent).not.toMatch(/answer\.columns|reading 'deep'/u);
			// The look and the role of a query the server refused: the revenue tile's.
			const refused = screen.getByText("Only admins can see revenue.");
			expect([said.className, said.getAttribute("role")]).toEqual([
				refused.className,
				refused.getAttribute("role"),
			]);
			expect(await screen.findByText("1,234")).toBeTruthy();
			expect(screen.getByRole("heading", { name: "By status" })).toBeTruthy();
			expect(told).toEqual([
				{
					error: expect.any(Error) as Error,
					widgetId: "byStatus",
					kind: "table",
					componentStack: expect.stringContaining("Body") as string,
				},
			]);
			expect(consoleTold(logged.mock.calls, told[0]?.error)).toBe(true);
		},
	);

	it("says it in the host's own words", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		render(
			<DashboardsProvider
				client={fakeClient([])}
				locale="en-US"
				renderers={{ ...BUILTIN_RENDERERS, table: faulty }}
				messages={{ ...ENGLISH, tileFailed: "Diese Kachel konnte nicht gezeichnet werden." }}
			>
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		expect(await screen.findByText("Diese Kachel konnte nicht gezeichnet werden.")).toBeTruthy();
	});

	it("tries again when its renderer changes", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const { rerender } = render(board(refusing));
		await screen.findByText(FAILED);
		rerender(board(drawing));
		expect(await screen.findByText("Drawn again")).toBeTruthy();
		expect(screen.queryByText(FAILED)).toBeNull();
	});
});

/** A body that throws while told to. */
function Body({ fails }: { fails: { now: boolean } }) {
	if (fails.now) throw new Error("Not drawn");
	return <p>Drawn</p>;
}

describe("the boundary round a tile's body", () => {
	it("keeps its error while what it draws is the same, and tries again once it changes", () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const fails = { now: true };
		const answer = { rows: [] };
		const tile = { widgetId: "w", kind: "table" };
		const { rerender } = render(
			<TileBoundary of={[answer]} said={FAILED} tile={tile}>
				<Body fails={fails} />
			</TileBoundary>,
		);
		expect(screen.getByRole("alert").textContent).toBe(FAILED);
		fails.now = false;
		rerender(
			<TileBoundary of={[answer]} said={FAILED} tile={tile}>
				<Body fails={fails} />
			</TileBoundary>,
		);
		expect(screen.getByRole("alert").textContent).toBe(FAILED);
		rerender(
			<TileBoundary of={[{ rows: [] }]} said={FAILED} tile={tile}>
				<Body fails={fails} />
			</TileBoundary>,
		);
		expect(screen.getByText("Drawn")).toBeTruthy();
	});
});
