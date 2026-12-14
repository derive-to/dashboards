import {
	bindPolicy,
	CONTRACT_VERSION,
	canonical,
	type DashOptions,
	type Model,
	namedPolicy,
	type Principal,
	policyBinding,
	principalTenant,
	type RequiredEntry,
	resolveMeasure,
	type SecondaryStorage,
	type SourceName,
	viaJoins,
	type WireFilter,
	type WireQuery,
} from "@derive-to/dashboards-core";
import { ENGINE_VERSION } from "@derive-to/dashboards-core/engine";
import { filterReads, readsOf } from "./authorize";
import type { Answered } from "./execute";
import { type Entries, entriesIn, memoryStorage } from "./storage";

export async function sha256(text: string): Promise<string> {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
	return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Invalidation follows what changes the rows, including filters defined by the host. */
export function manifest(
	options: DashOptions,
	query: WireQuery,
	constraints: readonly RequiredEntry[],
): SourceName[] {
	const { model } = options;
	const { sources, members } = readsOf(options, query);
	const seen = new Set(sources);
	const include = (source: SourceName, filter: WireFilter | undefined) => {
		if (filter) for (const name of filterReads(options, source, filter).sources) seen.add(name);
	};
	for (const member of members) {
		const def = resolveMeasure(model, query.source, member);
		if (def && "where" in def) include(query.source, def.where);
	}
	for (const { on, filter } of constraints) include(on, filter);
	for (const source of seen) {
		const def = model.sources[source];
		if (!def) continue;
		include(source, def.where);
		for (const join of viaJoins(def)) {
			const parent = def.joins?.[join];
			if (parent) seen.add(parent.to);
		}
	}
	return [...seen].toSorted();
}

/**
 * The bound row policy of each source the answer reads (its manifest: the query's sources, the
 * lock's, and every parent they are visible through): two viewers share an entry when those
 * bind alike, whatever the policies of sources it does not read.
 */
function boundPolicies(
	model: Model,
	principal: Principal,
	sources: readonly SourceName[],
): Record<string, unknown> {
	return Object.fromEntries(
		sources.flatMap((name): [string, unknown][] => {
			const def = model.sources[name];
			if (def === undefined) return [];
			const policy = policyBinding(def);
			if (typeof policy === "object" && "via" in policy) return [[name, "via"]];
			const rules = typeof policy === "string" ? namedPolicy(model, policy) : policy;
			return [[name, bindPolicy(rules, principal)]];
		}),
	);
}

type Entry = { at: number; value: Answered };

/** What decides an answer, besides the rows: everything that goes into its cache key. */
type CacheKey = {
	principal: Principal;
	/** The host's context and who read under it, where the host keeps contextual answers. */
	context?: string;
	actor?: string | null;
	query: WireQuery;
	lock: unknown;
	required: unknown;
	calendar: unknown;
	maxRows: number;
	/** The engine's `requestInstant` (now floored to the quantum); only a relative range reads it. */
	now: string;
	/** The sources whose epochs the entry depends on. */
	sources: readonly SourceName[];
};

const epochKey = (tenant: Record<string, string>, source: string) =>
	`dd:epoch:${canonical(tenant)}:${source}`;

export type Cache = {
	answer(key: CacheKey, compute: () => Promise<Answered>): Promise<Answered>;
	/** Drops a tenant's cached answers that read any of `sources` (every source when absent). */
	invalidate(tenant: Record<string, string>, sources?: readonly SourceName[]): Promise<void>;
};

const marked = (value: Answered, cache: "hit" | "stale" | "miss"): Answered => ({
	...value,
	receipt: { ...value.receipt, cache, answeredBy: cache === "miss" ? "base" : "cache" },
});

/**
 * Answers keyed by everything that decides them. Each source's epoch is in the key, so a write
 * invalidates by bumping the epochs of the sources it changed; old entries are never read again
 * and expire on their own.
 */
class ResultCache implements Cache {
	readonly #options: DashOptions;
	readonly #ttl: number;
	readonly #stale: number;
	readonly #storage: SecondaryStorage;
	readonly #entries: Entries<Entry>;
	readonly #inFlight = new Map<string, Promise<Answered>>();
	readonly #modelHash: Promise<string>;

	constructor(options: DashOptions, cache: NonNullable<DashOptions["cache"]>) {
		this.#options = options;
		this.#ttl = cache.ttl ?? 60;
		this.#stale = cache.staleTtl ?? 0;
		this.#storage = options.secondaryStorage ?? memoryStorage();
		this.#entries = entriesIn<Entry>(options.secondaryStorage);
		this.#modelHash = sha256(canonical(options.model));
	}

	async #keyOf(k: CacheKey): Promise<string> {
		const tenant = principalTenant(k.principal);
		const epochs = await Promise.all(
			k.sources.map(async (s) => (await this.#storage.get(epochKey(tenant, s))) ?? "0"),
		);
		const relative = k.query.time !== undefined && "last" in k.query.time.range;
		const parts = {
			v: ENGINE_VERSION,
			// The answer's shape as a client reads it: an answer cached in another shape is never read.
			contract: CONTRACT_VERSION,
			model: await this.#modelHash,
			tenant,
			policy: boundPolicies(this.#options.model, k.principal, k.sources),
			query: k.query,
			lock: k.lock,
			required: k.required,
			calendar: k.calendar,
			maxRows: k.maxRows,
			...(k.context === undefined ? {} : { context: k.context, actor: k.actor }),
			...(relative ? { now: k.now } : {}),
			epochs: Object.fromEntries(k.sources.map((s, i) => [s, epochs[i]])),
		};
		return `dd:result:${await sha256(canonical(parts))}`;
	}

	/** Computes once per key at a time, stores the answer, and hands every waiter the same one. */
	#refresh(key: string, compute: () => Promise<Answered>): Promise<Answered> {
		const running = this.#inFlight.get(key);
		if (running !== undefined) return running;
		const task = (async () => {
			try {
				const value = await compute();
				await this.#entries.set(key, { at: Date.now(), value }, this.#ttl + this.#stale);
				return value;
			} finally {
				this.#inFlight.delete(key);
			}
		})();
		this.#inFlight.set(key, task);
		return task;
	}

	/** A stale answer's refresh runs where the host runs background work, and never fails a request. */
	#background(task: Promise<unknown>): void {
		const quiet = task.catch(() => null);
		this.#options.advanced?.backgroundTasks?.handler(quiet);
	}

	async answer(k: CacheKey, compute: () => Promise<Answered>): Promise<Answered> {
		const key = await this.#keyOf(k);
		const entry = await this.#entries.get(key);
		if (entry !== null) {
			const age = (Date.now() - entry.at) / 1000;
			if (age < this.#ttl) return marked(entry.value, "hit");
			if (age < this.#ttl + this.#stale) {
				this.#background(this.#refresh(key, compute));
				return marked(entry.value, "stale");
			}
		}
		return marked(await this.#refresh(key, compute), "miss");
	}

	async invalidate(tenant: Record<string, string>, sources?: readonly SourceName[]): Promise<void> {
		const names = sources ?? Object.keys(this.#options.model.sources);
		await Promise.all(
			names.map(async (s) => {
				const current = Number((await this.#storage.get(epochKey(tenant, s))) ?? "0");
				await this.#storage.set(epochKey(tenant, s), String(current + 1));
			}),
		);
	}
}

/** The result cache, or undefined when the host did not ask for one. */
export function createCache(options: DashOptions): Cache | undefined {
	return options.cache === undefined ? undefined : new ResultCache(options, options.cache);
}
