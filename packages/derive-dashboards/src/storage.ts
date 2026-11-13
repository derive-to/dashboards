import type { SecondaryStorage } from "@derive-to/dashboards-core";

const MEMORY_ENTRIES = 1000;

/** The process's own storage when the host gives none: a bounded map, oldest entry out first. */
export function memoryStorage(limit = MEMORY_ENTRIES): SecondaryStorage {
	return memoryMap<string>(limit);
}

/** Values kept in this process, the oldest dropped past `limit`, each until its ttl (seconds). */
function memoryMap<T>(limit: number) {
	const entries = new Map<string, { value: T; expires: number }>();
	return {
		get(key: string): T | null {
			const entry = entries.get(key);
			if (entry === undefined || entry.expires <= Date.now()) {
				entries.delete(key);
				return null;
			}
			return entry.value;
		},
		set(key: string, value: T, ttl?: number): void {
			entries.delete(key);
			entries.set(key, { value, expires: ttl === undefined ? Infinity : Date.now() + ttl * 1000 });
			const oldest = entries.keys().next();
			if (entries.size > limit && oldest.done !== true) entries.delete(oldest.value);
		},
		delete(key: string): void {
			entries.delete(key);
		},
	};
}

/** Where answers are kept: as JSON in the host's storage, or as they are in this process's memory. */
export type Entries<T> = {
	get(key: string): Promise<T | null>;
	set(key: string, entry: T, ttl: number): Promise<void>;
};

export function entriesIn<T>(storage: SecondaryStorage | undefined): Entries<T> {
	if (storage === undefined) {
		// In memory there is nothing to parse: an answer read back is the object stored.
		const map = memoryMap<T>(MEMORY_ENTRIES);
		return {
			get: (key) => Promise.resolve(map.get(key)),
			set: (key, entry, ttl) => {
				map.set(key, entry, ttl);
				return Promise.resolve();
			},
		};
	}
	return {
		async get(key) {
			const stored = await storage.get(key);
			// The storage holds only what this class wrote.
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion
			return stored === null ? null : (JSON.parse(stored) as T);
		},
		set: async (key, entry, ttl) => {
			await storage.set(key, JSON.stringify(entry), ttl);
		},
	};
}
