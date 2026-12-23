import { canonical } from "../value/canonical";
import { isRecord } from "./display";

/**
 * An edit to a record of someone else's making (a widget's options, an app's own data on a
 * document), key by key: what it sets and what it takes out, of the record itself or, with `in`,
 * of the map one of its keys holds (a table's columns, by name). Two people who edit different
 * keys, or different entries of such a map, both keep their edit. That is as deep as it goes:
 * anything inside an entry is one value, since half of one person's and half of another's is
 * neither's.
 */
export type RecordEdit = {
	/** The key whose map to edit; the map is made when it is not there. */
	in?: string;
	set?: Readonly<Record<string, unknown>>;
	remove?: readonly string[];
};

type Loose = Readonly<Record<string, unknown>>;

/** The record after an edit. The one given is never changed. */
export function editRecord(record: Loose, { in: key, ...edit }: RecordEdit): Loose {
	if (key !== undefined) {
		const inner = Object.hasOwn(record, key) ? record[key] : undefined;
		return { ...record, [key]: editRecord(isRecord(inner) ? inner : {}, edit) };
	}
	const { set, remove } = edit;
	const gone = new Set(remove);
	const kept = Object.fromEntries(Object.entries(record).filter(([name]) => !gone.has(name)));
	return { ...kept, ...set };
}

/** What the keys of one record become: none when it stays as it is. */
function editTo(before: Loose, after: Loose): RecordEdit | undefined {
	const remove = Object.keys(before).filter((key) => !Object.hasOwn(after, key));
	const set = Object.fromEntries(
		Object.entries(after).filter(
			([key, value]) => !Object.hasOwn(before, key) || canonical(before[key]) !== canonical(value),
		),
	);
	if (remove.length === 0 && Object.keys(set).length === 0) return undefined;
	return {
		...(Object.keys(set).length === 0 ? {} : { set }),
		...(remove.length === 0 ? {} : { remove }),
	};
}

/**
 * The edits that turn one record into another, the smallest there are: a map both have is edited
 * inside, so only the entries that differ are named. None when the two are the same.
 */
export function recordEdits(before: Loose, after: Loose): RecordEdit[] {
	const maps = Object.keys(after).filter(
		(key) => Object.hasOwn(before, key) && isRecord(before[key]) && isRecord(after[key]),
	);
	const inside = maps.flatMap((key): RecordEdit[] => {
		const [was, is] = [before[key], after[key]];
		const edit = isRecord(was) && isRecord(is) ? editTo(was, is) : undefined;
		return edit === undefined ? [] : [{ in: key, ...edit }];
	});
	// A map both have is not a change here: its own edit, inside, says what is.
	const rest = Object.fromEntries(maps.map((key) => [key, before[key]]));
	const here = editTo(before, { ...after, ...rest });
	return here === undefined ? inside : [here, ...inside];
}
