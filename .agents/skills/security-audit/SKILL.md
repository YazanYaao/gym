---
name: security-audit
description: Review defensive controls during security-sensitive design or development involving identity, permissions, protected data, API boundaries, storage or secrets. Use for compliance summaries.
---

# Review security controls

1. Define the scope, protected resources, actors and operations. Use design documents, implementation, redacted configuration and existing test evidence. Keep the review read-only. Exclude penetration testing and exploit development.
2. For each applicable control below, record the required safeguard and supporting evidence by file or policy reference. Distinguish design intent from verified implementation.

| Control | Required safeguards |
| --- | --- |
| Authentication and sessions | Verify identity server-side. Require secure, HttpOnly cookies with appropriate SameSite policy for cookie sessions. Define idle and absolute expiry, rotation on privilege changes and revocation on logout. |
| RBAC | Map ADMIN, TRAINER and MEMBER to allowed operations. Deny unspecified access. Resolve current permissions from trusted state. |
| Ownership and IDOR | Scope reads and writes to authorized resources using stored ownership or approved assignments. Include lists, nested records and bulk operations. |
| Zod | Parse external parameters, query strings, headers, forms and bodies before use. Bound sizes and ranges, allowlist writable fields and reject invalid input. |
| Drizzle | Parameterize values, allowlist dynamic identifiers, select only necessary columns and apply access predicates in queries. Use transactions for dependent writes. |
| Server Actions and Route Handlers | Independently authenticate and authorize each protected entry point. Validate inputs and apply CSRF safeguards to cookie-authenticated mutations. Document public exceptions. |
| Redis | Isolate keys by environment and applicable organization, user and permission scope. Enforce access controls, explicit TTLs for transient data and invalidation on permission changes. |
| Secrets | Validate environment configuration at startup. Keep secrets in server-only storage, outside source control, public variables and client bundles. Document rotation responsibilities. |
| Errors and data protection | Return minimal response fields and safe errors. Redact personal data, credentials and session identifiers from logs. Keep internal diagnostics server-side. |

3. Return a **Compliance summary** naming the scope and evidence limits. Use one row per control.

| Control | Documented policy and evidence | Status | Required safeguard or follow-up |
| --- | --- | --- | --- |

Use Verified only with implementation evidence. Otherwise use Partial, Unverified or Not applicable with a reason. Never infer compliance from missing evidence.

4. End with **Human review**. List unresolved policy decisions, exceptions and deployment checks with the responsible role and evidence needed. State explicitly if none remain.
