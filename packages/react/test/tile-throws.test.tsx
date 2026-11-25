import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BUILTIN_RENDERERS, Dashboard, DashboardsProvider, type TileRenderer } from "../src/index";
import { TileBoundary } from "../src/tile-boundary";
import { fakeClient } from "./fake";

// A tile whose renderer throws (a host's renderer refusing an answer of a shape it does not
// draw, or failing for a reason of its own) says what went wrong in the tile's own error state,
// the one a refused query shows, and every other tile and the dashboard go on working. It tries
// again when what it draws changes: its answer, or its renderer.

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

/** What the renderer below says when it refuses. */
const REFUSAL = "answer.columns: Expected two fields to group by; the answer has Status.";

/** A renderer that refuses every answer, as a reader of another shape does. */
const refusing: TileRenderer = () => {
	throw new Error(REFUSAL);
};

/** A renderer that draws a word: the tile drew. */
const drawing: TileRenderer = () => <p>Drawn again</p>;

/** The dashboard, its table tiles drawn by the renderer given, what throws told to `onError`. */
const board = (table: TileRenderer, onError?: (error: unknown) => void) => (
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

describe("a tile whose renderer throws", () => {
	it("says what went wrong in its own error state, tells the host, and the other tiles still draw", async () => {
		const logged = vi.spyOn(console, "error").mockImplementation(() => {});
		const told: unknown[] = [];
		render(
			board(refusing, (error) => {
				told.push(error);
			}),
		);
		const said = await screen.findByText(REFUSAL);
		expect(said.closest(".dd-tile")).toBe(tileOf("By status"));
		// The look and the role of a query the server refused: the revenue tile's.
		const refused = screen.getByText("Only admins can see revenue.");
		expect([said.className, said.getAttribute("role")]).toEqual([
			refused.className,
			refused.getAttribute("role"),
		]);
		expect(await screen.findByText("1,234")).toBeTruthy();
		expect(screen.getByRole("heading", { name: "By status" })).toBeTruthy();
		expect(logged).toHaveBeenCalled();
		expect(told.map(String)).toEqual([`Error: ${REFUSAL}`]);
	});

	it("tries again when its renderer changes", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const { rerender } = render(board(refusing));
		await screen.findByText(REFUSAL);
		rerender(board(drawing));
		expect(await screen.findByText("Drawn again")).toBeTruthy();
		expect(screen.queryByText(REFUSAL)).toBeNull();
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
		const { rerender } = render(
			<TileBoundary of={[answer]}>
				<Body fails={fails} />
			</TileBoundary>,
		);
		expect(screen.getByRole("alert").textContent).toBe("Not drawn");
		fails.now = false;
		rerender(
			<TileBoundary of={[answer]}>
				<Body fails={fails} />
			</TileBoundary>,
		);
		expect(screen.getByRole("alert").textContent).toBe("Not drawn");
		rerender(
			<TileBoundary of={[{ rows: [] }]}>
				<Body fails={fails} />
			</TileBoundary>,
		);
		expect(screen.getByText("Drawn")).toBeTruthy();
	});
});
