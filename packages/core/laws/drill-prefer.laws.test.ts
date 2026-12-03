import { describe, expect, it } from "vitest";
import { type Model, validateModel } from "../src/index";
import { drillMembers } from "../src/query/drill/fields";

/**
 * Laws of the fields a model prefers for a drill's Breakdown (`drill.prefer`), on every
 * combination of a small world: a field that is plain, sensitive, hidden, both, or sensitive
 * only by its column (another field on the same column is marked), on the source itself or one
 * join away, named by itself or by its join.
 *
 * A drill offers a sensitive or a hidden field to nobody. So an entry that names one such field
 * is a model that contradicts itself, and it is refused, as a records column of the same kind
 * is: the model check passes exactly where a viewer who may read everything is offered the
 * field, first. A join stands for every field of it a drill may offer, so it is never refused
 * for the fields it leaves out.
 */
const FLAGS = {
	plain: {},
	sensitive: { sensitive: true },
	hidden: { hidden: true },
	both: { sensitive: true, hidden: true },
	/** Not marked itself: a second field on its column is, so it is sensitive by its column. */
	derived: {},
} as const;
type Flag = keyof typeof FLAGS;

const text = (column: string, flags: object = {}) => ({
	kind: "string",
	column,
	collation: "binary",
	...flags,
});

/** A deal with its owner, joined to its account: one of the two fields flagged, and a hint. */
function modelOf(at: "own" | "joined", flag: Flag, hints: object): Model {
	const flags = (where: typeof at) => (where === at ? FLAGS[flag] : {});
	/** The marked field beside the one named, on the same column, where the world asks for one. */
	const marked = (where: typeof at, column: string) =>
		where === at && flag === "derived" ? { marked: text(column, { sensitive: true }) } : {};
	return {
		version: 1,
		sources: {
			account: {
				table: "accounts",
				in: "main",
				key: ["id"],
				measures: { count: { kind: "count", merge: "sum" } },
				dimensions: {
					name: text("name", flags("joined")),
					tier: text("tier"),
					...marked("joined", "name"),
				},
			},
			deal: {
				table: "deals",
				in: "main",
				key: ["id"],
				joins: {
					account: { to: "account", on: [["account_id", "id"]], relationship: "many_to_one" },
				},
				measures: { count: { kind: "count", merge: "sum" } },
				dimensions: {
					owner: text("owner", flags("own")),
					stage: text("stage"),
					...marked("own", "owner"),
				},
				...hints,
			},
		},
		// The model is written as data, as a host's is before it is checked.
	} as unknown as Model;
}

const FIELD = { own: "owner", joined: "account.name" } as const;
const everything = () => true;
const CASES = (["own", "joined"] as const).flatMap((at) =>
	(Object.keys(FLAGS) as Flag[]).map((flag) => ({ at, flag })),
);

/** What the model check says of an entry that names one field of each kind. */
const REFUSAL: Record<Flag, readonly string[]> = {
	plain: [],
	sensitive: ["DRILL_PREFER_SENSITIVE"],
	hidden: ["DRILL_PREFER_SENSITIVE"],
	both: ["DRILL_PREFER_SENSITIVE"],
	derived: ["DRILL_PREFER_SENSITIVE"],
};
/** The joined source's fields a drill offers when the join is named: never the flagged one. */
const OF_JOIN: Record<Flag, readonly string[]> = {
	plain: ["deal.account.name", "deal.account.tier"],
	sensitive: ["deal.account.tier"],
	hidden: ["deal.account.tier"],
	both: ["deal.account.tier"],
	derived: ["deal.account.tier"],
};

describe("a field a model prefers for a drill", () => {
	it.each(CASES)(
		"passes the model check exactly where a drill offers it, first ($at, $flag)",
		({ at, flag }) => {
			const model = modelOf(at, flag, { drill: { prefer: [FIELD[at]] } });
			const issues = validateModel(model);
			const offered = drillMembers(model, "deal", everything);
			expect(offered.indexOf(`deal.${FIELD[at]}`) === 0).toBe(issues.length === 0);
			expect(offered.includes(`deal.${FIELD[at]}`)).toBe(issues.length === 0);
			expect(issues.map((i) => i.code)).toEqual(REFUSAL[flag]);
			expect(issues.map((i) => i.path)).toEqual(
				REFUSAL[flag].map(() => ["sources", "deal", "drill", "prefer", 0]),
			);
			expect(issues.every((i) => i.message.includes(`"${FIELD[at]}"`))).toBe(true);
		},
	);

	it.each(Object.keys(FLAGS) as Flag[])(
		"is refused where it is refused as a records column (%s)",
		(flag) => {
			const codes = (hints: object) =>
				validateModel(modelOf("own", flag, hints)).map((i) => i.code);
			const preferred = codes({ drill: { prefer: ["owner"] } });
			const shown = codes({ records: { columns: ["owner"] } });
			expect(preferred).toEqual(REFUSAL[flag]);
			expect(shown).toEqual(REFUSAL[flag].map(() => "RECORD_COLUMN_SENSITIVE"));
		},
	);

	it.each(Object.keys(FLAGS) as Flag[])(
		"is left out, and nothing refused, where its join is named (%s)",
		(flag) => {
			const model = modelOf("joined", flag, { drill: { prefer: ["account"] } });
			expect(validateModel(model)).toEqual([]);
			expect(drillMembers(model, "deal", everything)).toEqual(OF_JOIN[flag]);
		},
	);
});
