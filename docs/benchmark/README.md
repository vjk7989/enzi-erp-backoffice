# ERP benchmark — index

Deep research into how leading ERPs, retail suites and CRMs structure each module, compared with ENZI.
Each file has: sub-module map, flows (mermaid), feature matrix with an ENZI column and sources, screenshot index
(images kept locally under `sources/benchmark/img/<module>/`, gitignored), and ranked P1/P2/P3 additions with designs.

| Module | File | Products covered | Feeds |
|---|---|---|---|
| Procurement (Buying) | [procurement.md](procurement.md) | Odoo, SAP S/4 + Ariba, NetSuite, Dynamics 365 SCM, Zoho, Ginesys, Perfex | Phase 1b Buying v2 (ADR-033) |
| Procurement vs Ginesys docs | [../procurement-gap-audit.md](../procurement-gap-audit.md) | Ginesys One (91 features) | Phase 1b |
| Inventory | [inventory.md](inventory.md) | Odoo, SAP, NetSuite, Dynamics 365, Zoho, Ginesys, Unicommerce, Increff, LS Central | Phase 2 (ADR-032) |
| Warehouse | [warehouse.md](warehouse.md) | Odoo, SAP EWM, Dynamics 365, Zoho, Unicommerce, Increff | Phase 4 |
| Sales & distribution | [sales-distribution.md](sales-distribution.md) | Odoo Sales/POS/eCommerce/Loyalty, SAP SD, NetSuite, Dynamics 365 Commerce, Shopify, Unicommerce, Increff, Ginesys | Phase 3 |
| Production | [production.md](production.md) | Odoo MRP/Subcontracting/Quality/PLM, SAP fashion subcontracting, Dynamics 365, Apparel Magic, BlueCherry, Ginesys | Phase 5 (and work orders in Phase 1b) |
| Finance & accounting | [finance.md](finance.md) | Odoo, NetSuite OneWorld, SAP FI/CO, Dynamics 365, Zoho Books, Tally, Xero, Ginesys | Phase 6 |

Open questions for ENZI raised by the research: approval thresholds (ADR-033 demo values), accounting software (discovery 1.6 → in-house ledger + export recommended),
barcode/label scheme (6.4), chaotic bins vs fixed pick-faces, a customer-service role (9.11), who releases QC holds (3.6).
Limits: some vendor help centres blocked automated reading (Coupa, Procurify, WFX, Centric, parts of SAP/D365); those matrix cells are marked as not read.
