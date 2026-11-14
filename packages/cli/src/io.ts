/** Where a command runs and writes: its folder, and its two output streams. */
export type Io = { cwd: string; out: (line: string) => void; err: (line: string) => void };
