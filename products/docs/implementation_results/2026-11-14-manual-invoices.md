# Manual invoice creation

Added Create invoice action and independent manual invoice editor: customer details, up to 50
service lines, quantities, VAT-inclusive RON prices, notes, local draft save/reopen and explicit
review/submit. Drafts work before SmartBill setup. Shared ledger shows local drafts and edit links.
Manual invoices remain unpaid and never grant course access or alter stock. Admin APIs use the
existing authentication/origin/body controls; edits and submission require current revision.
The SmartBill worker preserves the single-attempt claim and ambiguous-outcome review behavior.

23 payment/invoice tests pass including manual validation, duplicate prevention, edits by
another admin, stale revision rejection and explicit submission. Actual SmartBill issuance
remains untested without credentials; no invoice was sent.
