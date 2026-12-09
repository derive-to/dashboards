---
"derive-dashboards": minor
---

A query provider can answer a page's reads together. `combines: true` lets the library ask reads that differ only in their measures as one read and cut each read's answer back out; `answerMany(reads, context)` takes several reads in one call, in DataLoader's batch contract. A merged read that fails is followed by each of its reads asked once alone, so one read never fails for another's measure. Reads wait `query.batchWaitMs` (default 10 ms) before they are sent. `checkProvider` (`derive-dashboards/core/conformance`) checks a provider against the contract on the host's own data. A cancelled tile stream now stops the host's reads at once and starts no more, and a provider read past its deadline is told as `QUERY_TIMEOUT`, not `PROVIDER_FAILED`.
