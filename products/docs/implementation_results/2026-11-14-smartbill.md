# SmartBill integration and invoice ledger

Added SmartBill V1 provider, paid-checkout invoice queue, disabled/draft default configuration,
secure file-based setup with read-only remote settings validation, and native Orders → Invoices
admin ledger with search/status/page controls and protected PDF preview/download.

Configuration lives in cf_env_paleologu-com with blank account/company/tax/unit settings.
No external SmartBill request, document, email or fiscal submission was made. The server never
issues final invoices from sandbox payments. Customer billing belongs to the buyer, including
when attendees are gift recipients or guests. Unknown issuance outcomes require manual review.

Tests: 20 payment/invoice tests including actual isolated CouchDB, plus 3 app configuration tests. Production build passed. Authenticated browser verified Orders → Invoices navigation, empty state, search and page-size control with HTTP 200 and no page error. Unauthenticated admin invoice/config/PDF endpoints return 404; customer invoice status returns 401. Merchant acceptance remains pending credentials.

Setup and routes: apps/paleologu-com/docs/smartbill.md. Limits: invoices from this integration
only; no historic SmartBill sync, B2B, mixed-tax lines, credit notes, automatic ambiguous-result
retry, or e-Factura/SPV workflow. Draft PDF preview needs SmartBill's own edit UI because drafts
have no final invoice number. No representative remote invoice was available for visual review.
