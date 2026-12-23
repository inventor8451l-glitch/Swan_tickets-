# SWAN TICKETS 2.0 — Product and Technical Build Plan

Status: Architecture baseline  
Target branch: `saas/manual-mpesa-v2`  
Platform owner: LinkedUp  
Deployment: Vercel  
Backend: Supabase (Postgres, Auth, RLS, Edge Functions, Realtime)  
Payments: Manual M-Pesa confirmation only — no host Daraja credentials and no STK push in this release.

## 1. Product definition

SWAN TICKETS 2.0 is a multi-tenant event-ticketing SaaS marketplace. Buyers discover events and purchase tickets. Hosts (event organisers) manage only their own organisation, events, orders, and manual M-Pesa confirmations. LinkedUp platform administrators manage the entire service, hosts, subscriptions, disputes, and audit records.

The platform does not collect or hold event ticket proceeds. Each host publishes one verified M-Pesa receiving phone number. Buyers send the exact amount to that number using their own M-Pesa app and submit the transaction receipt code. The host checks the actual incoming M-Pesa transaction on their own phone/statement and confirms or rejects the submitted payment in the host dashboard. A receipt code submitted by a buyer is a claim, not proof of payment.

## 2. Roles and access boundaries

### Buyer
- Browse published events and event details.
- Select ticket types and quantities.
- Provide name, email, and normalized Kenyan phone number.
- See host payment instructions and submit an M-Pesa receipt code.
- Track payment status and access tickets only after host confirmation.
- View their own orders and tickets and raise a dispute/report.

Guest checkout is supported. Buyer accounts are optional in the first release.

### Host
- Register and verify email; submit a phone number and organisation profile.
- Complete platform onboarding and have their host account approved by LinkedUp before publishing.
- Choose one M-Pesa receiving phone number (no Daraja fields, credentials, callbacks, STK push, or automated collection).
- Create and manage their own events and ticket types.
- View only their own events, orders, sales and confirmations.
- Confirm or reject buyer-submitted M-Pesa receipt codes after checking actual funds received.
- View subscription plan, renewal date, and payment status.
- Use a host QR scanner to validate tickets for their own events.

### Platform administrator (LinkedUp)
- Dedicated, separately protected admin area.
- View and search all hosts, buyers, events, orders, subscriptions, disputes, and audit events.
- Approve, suspend, reinstate, or terminate host access.
- Create and manage subscription plans, manually verify subscription payments, activate/renew/pause subscriptions, and grant documented exceptions.
- Set host sales limits, platform settings, and moderation rules.
- Review disputes and record outcomes.
- Every privileged action must be audited.

Admin access is granted only by a server-side allowlist / protected admin membership record. No user can become an admin by editing signup metadata or a browser request. The initial platform owner must be provisioned through a controlled one-time administrative process.

## 3. Payment and order model — manual M-Pesa only

1. Buyer selects tickets. Server recalculates all prices and totals from database records.
2. Server creates a short inventory hold using an atomic database operation. Initial checkout hold: 10 minutes.
3. Checkout displays the host's verified M-Pesa phone number, recipient name (if configured), exact amount, and clear instructions to send money outside the platform.
4. Buyer submits the M-Pesa receipt code, payer phone number, and amount paid. Validate input format and rate limits. Do not claim that a receipt code proves payment.
5. Order enters `pending_host_confirmation`. A submitted code extends the inventory reservation for a configurable confirmation window (default 2 hours), subject to host sales/abuse limits.
6. Host sees a pending badge and order details. Host independently checks the incoming transaction on their M-Pesa phone/statement, then confirms or rejects.
7. Confirmation is a single atomic, idempotent server-side operation. It verifies host ownership, order state, expected amount, code uniqueness, inventory reservation and expiry/grace rules. Only then are tickets issued and the buyer emailed.
8. Rejection requires a reason, records the decision, notifies the buyer and releases inventory.
9. Expired orders release held inventory. Late-payment handling must not silently oversell: a host may accept a late payment only if inventory remains available or an admin resolves the case.
10. Receipt codes are unique platform-wide after normalization, not merely unique per host. The database enforces uniqueness. Duplicate code submissions are blocked and flagged for review.

The platform never describes manual confirmation as automatic M-Pesa verification. It is a host attestation backed by the host's own transaction check.

### Platform subscriptions
Host subscription payments are separate from event ticket payments. In the first release, hosts pay LinkedUp using a separately configured platform M-Pesa number and submit a receipt code. LinkedUp admin manually verifies the incoming payment and activates/renews the subscription. The platform must never reuse a host's ticket-payment receipt as a subscription payment.

Initial subscription statuses: `trial`, `pending_payment`, `active`, `past_due`, `suspended`, `cancelled`, `expired`. Subscription actions are audited. Plan limits are enforced server-side.

## 4. Tenant isolation and security

- Supabase RLS is mandatory on every exposed tenant table.
- Host ownership is derived from the authenticated user's server-side membership, never from a client-supplied host ID.
- Host queries and mutations must be scoped by RLS and verified again in privileged Edge Functions.
- Cross-host IDOR tests must prove Host A cannot read, update, delete, confirm, scan, or export Host B records even when guessing UUIDs.
- Admin privileges are checked against a protected database membership table. Never trust user-editable `user_metadata`.
- No service-role key or privileged secret is sent to the browser.
- Secrets are stored only in Supabase/Vercel secret environment variables. The repository may contain a placeholder-only `.env.example`, never real keys.
- Login, signup, OTP, checkout, receipt-code submission, host confirmation, dispute, and scanner actions are rate-limited.
- All sensitive state transitions are atomic, idempotent, and audited.
- Use secure HTTPS, short-lived sessions where appropriate, strict CORS, request-size limits, input validation, and least-privilege grants.
- Host suspension is enforced server-side and immediately blocks publishing, checkout confirmation, and dashboard mutations. Preserve records for audit/legal retention; do not hard-delete operational history.
- Customer data is private and only disclosed to the relevant buyer, host for their own orders, or authorised platform admins as needed.

## 5. Inventory, orders and tickets

- Ticket inventory is held and released by database transactions / RPCs, not client-side arithmetic.
- Enforce `quantity_sold + quantity_held <= quantity` under concurrent checkout.
- Order states: `created`, `awaiting_payment`, `pending_host_confirmation`, `paid`, `rejected`, `expired`, `disputed`, `refunded`.
- Ticket states: `valid`, `used`, `void`.
- Each ticket has an unguessable signed identifier. QR payloads must not expose buyer PII.
- Scanner validation checks event/host ownership, ticket signature, ticket state, and duplicate scans server-side. A ticket can only be checked in once.
- Ticket issue and email delivery are idempotent; retries must not create duplicate tickets.
- A buyer receives tickets only after a verified host confirmation action.

## 6. Subscription and administration features

### Host dashboard
- Overview: sales, paid orders, pending confirmations, upcoming events, subscription status.
- Events: create, edit, draft, publish, cancel, archive.
- Ticket types and inventory.
- Orders and payment confirmations.
- M-Pesa receiving phone settings and verification status.
- QR door scanner.
- Sales reports and downloadable exports.
- Subscription plan, renewal date, payment instructions, and submitted subscription receipts.
- Support and dispute reporting.

### LinkedUp admin portal
- Separate admin route and navigation, protected by server-side admin membership and step-up verification.
- Overview metrics: gross ticket sales recorded, confirmed orders, pending confirmations, active hosts, suspended hosts, subscription revenue recorded, expiring subscriptions, disputes.
- Host directory with search, status, plan, sales and activity.
- Host detail view: organisation profile, events, orders, disputes, subscription history and audit timeline.
- Actions: approve, suspend, reinstate, change plan, adjust limits, record admin notes.
- Subscription plans: create/edit/retire plans; set price, duration, event limits, ticket limits, and features.
- Subscription payments queue: verify or reject submitted receipt codes with evidence/notes; activate or renew on verification.
- Dispute queue and resolution history.
- Audit log with actor, action, target, timestamp, reason and safe metadata.
- Admin actions require confirmation for destructive/high-impact changes and a mandatory reason.

## 7. Proposed data model

Final schema must be reconciled against the live Supabase schema before applying migrations. Proposed entities:
- `profiles` (auth user, role/status, contact verification)
- `hosts` (owner user, organisation profile, approval/suspension status, verified M-Pesa number)
- `host_members` (optional multi-staff membership; owner/admin roles within one host)
- `subscription_plans`
- `host_subscriptions`
- `subscription_payment_submissions`
- `events` (host_id)
- `ticket_types` (event_id, price, quantity, held, sold)
- `orders` (host_id, buyer contact, amount, state, expiry)
- `order_items`
- `payment_submissions` (order_id, normalized receipt code, payer phone, amount, state)
- `tickets` (order_id, signed token, state, scanned_at)
- `ticket_scans` (ticket_id, host_id, scanner, timestamp, result)
- `disputes`
- `audit_logs`
- `notification_outbox` (reliable email retries)
- `admin_members` (protected allowlist)
- `platform_settings` (server-managed settings)

Use foreign keys, check constraints, unique indexes, indexes on tenant and status lookups, and append-only audit history. Avoid duplicating sensitive payment details unnecessarily.

## 8. Build sequence and acceptance tests

1. **Baseline and recovery:** confirm repository, deployment, live schema, Edge Functions, secrets inventory, and backup/restore plan. Preserve the current production release.
2. **Foundation:** modular frontend, auth, profiles, host onboarding, admin allowlist, RLS and cross-tenant isolation tests.
3. **Host operations:** host dashboard, event CRUD, ticket types, publication approval.
4. **Buyer journey:** public event discovery, event details, checkout, atomic inventory holds.
5. **Manual M-Pesa:** phone verification, receipt submission, host confirmation/rejection, expiry, notifications and audit.
6. **Tickets:** signed QR issuance, buyer ticket page/email, scanner and duplicate-scan prevention.
7. **LinkedUp admin:** host moderation, subscription plans and verification, disputes, audit.
8. **Hardening and launch:** responsive testing, accessibility, load/concurrency tests, sandbox, monitoring, backups, restore drill and production acceptance.

Each milestone must include a working demonstration, exact test steps, automated tests where practical, and a rollback path. Do not progress to production payments until the previous milestone passes.

## 9. Explicitly out of scope for this release

- Host Daraja credentials, STK push, host-specific callbacks, and automated host M-Pesa collection.
- Platform custody or pooling of ticket-sale funds.
- Automatic deductions from host M-Pesa payments.
- Cross-host multi-event cart in a single payment. Version 1 checkout is one event / one host per order.
- Automatic refund execution through M-Pesa.
- SMS gateway integration unless separately approved and configured.

## 10. Required operational safeguards

- No real customer records are copied into seed/demo data.
- Seed only fake hosts, fake events, and simulated receipts in sandbox.
- Sandbox mode must be impossible to enable in production accidentally.
- All host and admin actions are attributable and audited.
- Backups and restoration must be tested before launch.
- Privacy notice, host terms, buyer terms, cancellation/refund policy, and subscription terms must be published before accepting live customers.
- Production launch requires explicit owner approval after end-to-end acceptance tests.


## 11. Versioning, domain routing and reversible launch

- SWAN TICKETS 1.0 and 2.0 are separate releases. Do not overwrite or delete the 1.0 source, deployment, database records, or recovery materials during the V2 build.
- Keep the existing V1 deployment available as a legacy/rollback release. Prefer assigning it a dedicated address such as `legacy.swantickets.site` (or another owner-approved subdomain) and protect it from public customer access if it contains client-specific material or private data. If access protection cannot be configured safely, keep it on its existing deployment URL with access restricted rather than exposing it on a public legacy subdomain.
- Build and test V2 on its own branch and preview deployment. The existing V1 production deployment must remain unchanged throughout development.
- The canonical public address after V2 passes acceptance testing will be `https://swantickets.site` (and `www.swantickets.site` should redirect consistently to the chosen canonical host).
- Do not change apex/www DNS records or assign the production domain to V2 until the owner explicitly approves the cutover after reviewing the V2 production candidate.
- Before cutover: capture a V1 recovery point, verify the V1 deployment URL still works, confirm the V2 deployment and environment variables, test auth/checkout/admin flows, and record the current DNS/domain assignments.
- Cutover must be reversible: move the apex domain to the approved V2 deployment while retaining the V1 deployment and its separate URL. If a critical regression occurs, reassign the apex domain to the preserved V1 deployment and investigate V2 on its preview URL.
- Do not point both releases at the same mutable application/database configuration by accident. Keep V2 schema changes additive and isolated until migration and rollback implications are understood. Never run destructive V2 migrations against V1 data.
- Preserve any legitimate V1 records needed for legal, accounting, support, or contractual reasons. Do not republish client-specific branding, private customer data, or assets without permission. V1 preservation is for recovery and legitimate historical access, not a public re-release of disputed client material.
