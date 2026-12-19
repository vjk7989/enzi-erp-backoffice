# Track I board — E4 Fabric rolls (`docs/bmad/epics/e4-fabric-rolls.md`)

Integration branch: `track/i-e4` (local only). Markers at line end: `[ ]` pending · `[.]` ongoing · `[x]` done.

- E4.1 Domain: rolls on receipt lines, roll posting, roll view, QC decision, issue by roll [x] 82553f47
- E4.2 Receipt form and detail: record rolls; garment queue leaves out fabric [x] a840474b
- E4.3 Fabric rolls page: list, detail, QC decisions, nav, warehouse task [x] 353ffa85
- E4.4 Issue by roll to the work order, and the epic e2e [x] 87ee77f3

Track gate (2026-12-19, on 87ee77f3): domain whole suite 9,618/9,618 · web buying/purchase-orders, buying/receipts, stock/rolls, stock/inspection, warehouse/tasks, shell 3,342/3,342 · lint · typecheck (--force) · e2e e4-fabric-rolls + work-orders + stock-levels-receipts + warehouse-inbound 11/11. Ready for the main session's epic gate.
