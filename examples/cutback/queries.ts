// What the comparison asks: its kinds start with these, and the sample dashboard stores them.
export const audience = {
	kind: "aggregate",
	source: "plays",
	measures: [{ id: "players", measure: "plays.players" }],
} as const;
const fields = [
	"players",
	"plays",
	"newcomers",
	"repeaters",
	"observed",
	"replayed",
	"eligible",
	"returned",
	"either",
] as const;
const mode = { id: "mode", member: "plays.mode" } as const;
export const main = {
	...audience,
	dimensions: [mode],
	measures: fields.map((id) => ({ id, measure: `plays.${id}` as const })),
};
export const interval = (member: "plays.day" | "plays.slot") => ({
	...main,
	dimensions: [{ id: "period", member }, mode],
});
