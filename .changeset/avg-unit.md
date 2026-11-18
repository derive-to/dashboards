---
"derive-dashboards": patch
---

An average and a percentile measure can carry a `unit` (`unit: "USD"`), as a sum, a min and a max already could. An average of amounts is an amount: tiles write it "$347.01", where before the model check refused the field and the value read "347.01".
