import { defineModel, type Viewer } from "@derive-to/dashboards-core";
import { describe, expectTypeOf, it } from "vitest";
import {
	type BetterAuthSession,
	betterAuthViewer,
	deriveDashboards,
	sessionViewer,
} from "../src/index";
import { fixtureOptions } from "./fixture";

const auth = {
	api: { getSession: () => Promise.resolve<BetterAuthSession | null>(null) },
};

/** A model with one tenant key: its viewer must carry an `org`. */
const model = defineModel({
	version: 1,
	tenant: { keys: ["org"] },
	sources: {
		task: {
			in: "main",
			key: ["id"],
			tenant: { columns: { org: "org_id" } },
			policy: "all",
			measures: { count: { kind: "count", merge: "sum" } },
			dimensions: {},
		},
	},
});

describe("viewer helpers keep the tenant keys", () => {
	it("types betterAuthViewer's viewer by the key it is given", () => {
		const viewer = betterAuthViewer(auth, { tenant: "org" });
		expectTypeOf(viewer).returns.resolves.toEqualTypeOf<
			(Viewer & { tenant: Record<"org", string> }) | null
		>();
		deriveDashboards({ ...fixtureOptions().options, model, viewer });
	});

	it("types sessionViewer's viewer by the keys `to` returns", () => {
		const viewer = sessionViewer(
			(r: Request) => r.headers.get("cookie"),
			(id) => ({ id, tenant: { org: id } }),
		);
		expectTypeOf(viewer).returns.resolves.toEqualTypeOf<
			(Viewer & { tenant: Record<"org", string> }) | null
		>();
		deriveDashboards({ ...fixtureOptions().options, model, viewer });
	});

	it("gives a plain viewer with no tenant, which a model with tenant keys refuses", () => {
		const viewer = betterAuthViewer(auth);
		expectTypeOf(viewer).returns.resolves.toEqualTypeOf<Viewer | null>();
		// @ts-expect-error a model with tenant keys needs a viewer that carries them
		deriveDashboards({ ...fixtureOptions().options, model, viewer });
	});
});
