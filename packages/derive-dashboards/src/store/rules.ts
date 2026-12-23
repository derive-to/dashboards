import { type Kinds, kindsWith, type Mirror, type Model } from "@derive-to/dashboards-core";

/** What a store holds its writes to, besides their own shape. */
export type StoreRules = {
	/** The model a widget's options may name fields of. */
	model?: Model | undefined;
	/** The kinds of widget, whose options and queries an edit is checked with. */
	kinds?: Kinds | undefined;
	/** The host's copy of each dashboard, kept in step. */
	mirror?: Mirror | undefined;
};

/** The kinds a store knows when it is given none: the library's. */
export const KIT: Kinds = kindsWith();
