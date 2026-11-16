# Benchmarks

Benchmarks measure the library's own time per query, not the database's. The current result
is in [examples/acme/bench/README.md](../examples/acme/bench/README.md) (library overhead on the
Acme workload, database time removed); this file fixes the conditions every result states, so
numbers stay comparable. Database time, concurrency and browser cost are not measured yet.

## Conditions every result states

- **Hardware:** CPU model, cores, memory.
- **Runtime:** Node, Bun or Deno version; or the Workers runtime.
- **Database:** engine and version, and whether it ran on the same machine.
- **Cache state:** cold (first request after start) or warm.
- **Time storage mode:** for text timestamps, whether values are parsed in SQL per row or
  stored in a constrained fixed format.

## What is timed

From the request entering the handler to the response leaving it, minus the time spent
waiting on the database. Reported as p50 and p95 over at least 1,000 requests.

## Target

Under 1 ms of library time per query at p95, on the first host's workload.
