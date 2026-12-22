# Generality review

Derive Dashboards is a custom dashboard system that any app can plug into. A feature that
fits only the app it came from, or that solves one case where a primitive would solve the
family, is a cost every host pays: they cannot express the next case without a fork, and
the next agent adds one more special case beside it.

Run this review on every benchmark, `diff` and `codebase`. Read the new or changed parts of
the query, model, document and result contracts, the public exports and the renderer API,
then ask each question below. Record what you find in the ledger,
[`docs/audits/generality.md`](../../../../docs/audits/generality.md).

## Questions

1. **A primitive or a named case?** A closed list of names (`fn: "share" | "change"`) where
   a smaller primitive would say all of them (a formula ref to the total or the previous
   row). Names belong in the editor as presets that write the primitive.
2. **Is every choice explicit?** One setting meant for one thing silently deciding another
   (the rows' order also choosing which series survive a limit). Each decision gets its own
   field with a stated default.
3. **One shape per concept?** A new top-level field for each new kind of row, option or
   level (`other`, `totals`, `segmentOther`), so every consumer learns each one. Prefer one
   shape that a marker or tag extends.
4. **Ambiguous values?** A value that means two things (a null that is both "empty" and
   "every other value"). Every cell, code and default has one meaning.
5. **Whose knowledge is this?** Anything that names one host's tables, words, roles or
   workflows in the core, or a default that only makes sense for one product. Host
   knowledge lives in the host's model and document.
6. **Can a host extend it without a fork?** A switch over a closed set that a host would
   need to add to (widget kinds, formats, comparisons, functions) and has no registry or
   open form.
7. **Declared but not honoured?** A field the contract accepts that nothing reads, so a
   host sets it and nothing happens.
8. **Composition over addition?** Before a new engine path, check whether the feature is a
   rewrite into queries the engines already answer, as segments are.

## How it counts

- A finding the scope **adds** that fails a question is a deduction in Untangled (shape,
  ownership) or Legible contract (ambiguity, a field nothing honours). Fix it, or record a
  decision in the ledger with the reason it stays. A finding with neither fails the
  audit.
- A limit already in the ledger costs nothing until the work touches it. Then the work
  either closes it or says why not.
- Every benchmark report has a **Generality** line: what was reviewed, what was added to or
  closed in the ledger.
