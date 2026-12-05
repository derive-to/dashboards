import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Failed } from "../src/drill/PanelStates";
import type { DrillController } from "../src/drill/useDrill";
import { DashboardsError } from "../src/errors";
import { DashboardsProvider } from "../src/index";
import { fakeClient } from "./fake";

afterEach(cleanup);

/** A controller that failed with `error`: only what the failed state reads. */
const failedWith = (error: Error) =>
	({ error, retry: () => {} }) as Pick<DrillController, "error" | "retry"> as DrillController;

const shown = (error: Error) => {
	render(
		<DashboardsProvider client={fakeClient([])} locale="en-US">
			<Failed d={failedWith(error)} close={() => {}} />
		</DashboardsProvider>,
	);
	return screen.getByRole("alert");
};

describe("a drill that failed", () => {
	it("says a refusal that asking again gets again in its words, with no Try again", () => {
		const alert = shown(
			new DashboardsError(400, {
				code: "PROVIDER_UNSUPPORTED",
				message: "Rows can't be sorted by a calculation yet.",
			}),
		);
		expect(alert.textContent).toBe("Rows can't be sorted by a calculation yet.");
		expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
	});

	it("offers Try again where asking again may work: a server's failure", () => {
		shown(new DashboardsError(500, { code: "PROVIDER_FAILED", message: "The engine failed." }));
		expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
	});
});
