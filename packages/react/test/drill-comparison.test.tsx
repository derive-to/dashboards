import type {
	DrillAnswer,
	DrillBody,
	DrillComparisonView,
	DrillState,
} from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { Comparison } from "../src/drill/Comparison";
import { DashboardsProvider } from "../src/index";
import { fakeClient, receipt } from "./fake";

afterEach(cleanup);
const state: DrillState = {
	origin: { kind: "dashboard", dashboardId: "default:acme", widgetId: "offers", picks: {} },
	execution: "run",
	path: ["offers#1"],
	view: { by: "comparison", member: "offer.coupon", thenBy: "offer.plan" },
};
const parent: DrillComparisonView = {
	by: "comparison",
	drill: { answer: "coupon-rows" },
	thenBy: { id: "offer.plan", label: "Plan" },
	answer: {
		receipt,
		status: "complete",
		columns: [
			{ id: "d1", role: "dimension", type: "string", label: "Coupon" },
			{ id: "m1", role: "measure", type: "int", label: "Shown" },
		],
		rows: [
			["SAVE", 6],
			[{ mark: "all" }, 6],
		],
	},
};
const answer: DrillAnswer = {
	state,
	path: [{ kind: "group", label: "Offer type", value: "Discount" }],
	view: parent,
};

it("requests the sealed coupon row on expansion and puts the plans under its metrics", async () => {
	const requests: DrillBody[] = [];
	const client = {
		...fakeClient([]),
		drill: (body: DrillBody) => {
			requests.push(body);
			const view: DrillComparisonView = {
				by: "comparison",
				drill: { answer: "plan-rows" },
				answer: {
					...parent.answer,
					rows: [
						["Basic", 6],
						[{ mark: "all" }, 6],
					],
				},
			};
			return Promise.resolve({ ...answer, state: body.state, view });
		},
	};
	render(
		<DashboardsProvider client={client}>
			<Comparison answer={answer} view={parent} />
		</DashboardsProvider>,
	);
	expect(screen.getByRole("heading", { level: 4, name: "Offer type Discount" })).toBeDefined();
	expect(requests).toHaveLength(0);
	const coupon = screen.getByRole("button", { name: /SAVE.*Plan/u });
	fireEvent.click(coupon);
	const plan = await screen.findByRole("rowheader", { name: /SAVE.*Basic/u });
	const controls = coupon.getAttribute("aria-controls");
	expect(controls).toBeTruthy();
	expect(plan.closest("tbody")?.id).toBe(controls);
	expect(requests.map((r) => [r.state.path, r.state.view])).toEqual([
		[["offers#1", "coupon-rows#0"], { by: "comparison", member: "offer.plan" }],
	]);
	fireEvent.click(coupon);
	expect(screen.queryByText("Basic")).toBeNull();
});
