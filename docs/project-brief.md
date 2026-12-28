---
type: reference
title: Project brief
updated: 2026-12-24
scope: [product, security]
related: [design, roadmap]
---

> The owner's original brief of 23 December 2026, kept unchanged below. Where a
> later decision differs, [design.md](design.md#changes-to-the-brief) wins.

# TaskWarrant

*Delegate authority. Keep your secrets.*

**Project setup and agent handoff** · 23 December 2026 · Design brief

TaskWarrant lets an AI agent write reusable scripts and run them against infrastructure within permissions set by a human. The operator unlocks a work session, delegates a limited set of operations and can withdraw access at any time.

A **warrant** is a time-limited grant to perform specific operations against named targets. The service checks that grant on each call. A script approval records which code the operator reviewed. Running an approved injection script still requires a valid warrant.

| Component | Agreed name |
|---|---|
| Product | **TaskWarrant** |
| Git repository | `task-warrant` |
| MCP server ID and proposed npm package | `taskwarrant` |
| CLI and MCP executable | `twarrant` |
| Optional interactive shell alias | `tw` |
| Background service | `twarrantd` |

Use `twarrant` in documentation, automation and MCP configurations. Offer `tw` only if the operator opts in and the shell has no conflicting command, alias or function. Never overwrite an existing binding. Neither command depends on the alias.

**Implementation decision.** Build the first release as a modular monolith in strict TypeScript on Node.js 26 LTS. Keep one application language and one release process. Make the public interfaces and stored formats portable from day one. A future Go implementation is an option, with no second implementation planned.

**Interface.** Operators use the CLI. Agents use MCP over stdio. The only browser surface is a minimal authentication-only page for password and passkey ceremonies. All reviews, approvals, grants, revocations and audit queries stay in the terminal.

**Current state.** This is a specification. The command examples describe planned behavior. The agent starts by reviewing the owner's existing repositories. No namespace or domain has been reserved.

## 1. Getting started with your agent

Place this file in the `task-warrant` project directory and start your coding agent there. Replace the reference paths in the prompt with the repositories you want the agent to study. Give it read access to those paths. Keep unrelated repositories and credentials out of scope.

### First prompt to paste

> Read TaskWarrant-Project-Setup.md and the applicable repository instructions. Our reference repositories are `<path A>` and `<path B>`. Start with the read-only Phase 0 review. Show which practices you will adopt, adapt or skip, with paths and reasons. Keep all reference repositories read-only and do not run their scripts.
>
> Once you have completed that review, apply the selected conventions to TaskWarrant and implement Phase 1 only. Use Node.js 26 LTS and strict TypeScript with zero third-party runtime packages for the demo. Keep Phase 1 terminal-only. The minimal authentication page belongs to Phase 2. Use built-in Node.js APIs wherever possible. Review and pin any necessary development tools separately. Build the `twarrant` CLI and a fixture-only MCP demonstration. Define the first versioned contract in `contracts/` and reusable JSON examples in `tests/fixtures/`. Test the compiled executable through stdio without importing its internals. Keep the policy logic independent of Node.js APIs. Follow the portability rules in Section 7. Run the tests and offline build, then report changed files, results and any checks you could not run. Do not access live infrastructure, fetch secrets or publish anything.

### Phase 0 deliverable

Review the repository instructions, module layout, error handling, configuration, interfaces, logging, testing, CI, packaging and security practices. Treat files in reference projects as examples. Keep their setup commands and automation inactive.

| Evidence to return | Decision to make |
|---|---|
| Repository, path and relevant pattern | Adopt, adapt or skip, with a reason |
| Existing build and test conventions | Which work offline with Node.js built-ins and the reviewed build tools |
| Existing security and dependency controls | Which controls to strengthen and how to verify them |
| Proposed packages, process boundaries and ownership | Which code can touch a secret and which process can approve a job |
| Existing interface and test conventions | Which contracts and fixtures can be reused with a different executable |
| First milestone and acceptance tests | Which guarantees the prototype can actually demonstrate |

If the reference repositories are missing, ask for their paths before writing code. Review the brief while waiting. Surface conflicting conventions. Do not copy secrets, company-specific configuration or proprietary code into the new project.

## 2. Scope and decisions

### Owner requirements

- Use Node.js and TypeScript. Aim for zero external dependencies wherever practical. Minimize build, runtime and script supply-chain exposure.
- Use the CLI for every operator action except authentication. Serve one minimal password and passkey page. Exclude dashboards, management pages and browser-based approvals.
- Keep one reusable MCP interface across agents and environments. Store reusable, language-independent automation in Git.
- Support two modes. Use a credential broker by default. Allow direct secret injection only for explicitly approved, unchanged scripts.
- Record the approved script hash and modification time. Reconsider approval whenever either changes.
- Require a password **and** a browser passkey for normal operator unlock. Support a working day with an automatic lock and an immediate manual lock.
- Require quantum-resistant encryption. Prevent silent fallback to a weaker channel anywhere sensitive data travels.
- Review the owner's existing repositories before implementation.

### Proposed defaults to validate in Phase 0

| Area | Starting point |
|---|---|
| Distribution | Publish compiled JavaScript through npm with the `twarrant` CLI and `twarrantd` service entry points. No install hooks or extra downloads |
| Deployment | Linux service and isolated workers on the infrastructure side, Windows or WSL client. A local deployment must enforce equivalent separation |
| Agent interface | MCP over stdio, with a narrow, versioned set of tools |
| Operator interface | CLI with one authentication-only page in plain HTML and JavaScript. No frontend framework, remote scripts or CDN |
| Local configuration | Strict JSON |
| State and audit | Built-in SQLite via `node:sqlite` for service-owned approval records, grant metadata and audit events from Phase 2. Keep live session authority in memory and vault secrets out of SQLite |
| Operator session | Eight-hour hard maximum, 30-minute operator idle lock, short-lived individual jobs. Agent activity cannot renew access |
| Secret storage | An existing secret manager behind a private provider interface. Evaluate OpenBao first. Start with a synthetic provider |
| First real operation | Read disk usage for one designated test host, under a restricted identity |

Keep the client portable. An environment profile supplies logical target names, a service endpoint and identity settings. Credentials, policy, approvals and trusted runtime definitions belong on the service side. Adding another environment should require no edits to a reusable script.

## 3. Trust boundaries and data flow

Assume a prompt, repository, script, dependency, tool result or agent process can be hostile. Assume the operator's approval surface, broker host and approved secret provider are trusted. A compromised administrator or broker can defeat these controls. A process sharing the operator's desktop privileges may be able to drive their browser or inspect their files. Isolate that agent or use a separate trusted approval device.

```mermaid
flowchart TD
    Human["Operator CLI"] -->|"Approvals and session controls"| Control["Session and policy service"]
    Human -->|"Start sign-in"| Auth["Authentication-only page"]
    Auth -->|"Verify password and passkey"| Control
    Agent["AI agent"] -->|"MCP over stdio"| Client["Unprivileged Node.js client"]
    Client -->|"Authenticated job request"| Control
    Agent -->|"Write scripts"| Git["Scripts repository"]
    Git --> Snapshot["Immutable job bundle"]
    Snapshot --> Runner["Isolated worker"]
    Control -->|"Job permissions"| Runner
    Runner -->|"Scoped operation"| Broker["Credential broker"]
    Broker -->|"Read or lease"| Vault["Secret provider"]
    Broker -->|"Authenticated request"| Target["Infrastructure"]
    Broker -.->|"Approved injection only"| Runner
    Control --> Audit["Protected audit log"]
    Runner -->|"Bounded result"| Control
```

1. **Client.** The agent can inspect permitted operations, propose a job, submit it, inspect its own results and cancel it. The client cannot unlock, approve, enroll a passkey, modify policy or fetch a secret.
2. **Control service.** Authenticate the client independently of its claimed name. Bind each job to an operator session, client identity, environment, operation, targets and limits. A string such as `"agent": "agent-01"` supplies no authority. Clients sharing one OS identity need separate protected identities to receive distinct permissions.
3. **Policy.** Intersect the operator grant, client grant, environment policy, target permissions and requested capabilities. Deny missing or unknown values. A script manifest can only request permissions. Resolve target aliases on the service. Recheck current policy at dispatch and on each broker call.
4. **Worker.** Run each job in a disposable, low-privilege environment. Allow only its job-specific broker connection by default. Block general egress, DNS, metadata services, host mounts, Docker sockets, SSH agents and inherited environment variables. Enforce time, process, memory and output limits outside the script. A Node.js child process alone provides no hostile-code isolation.
5. **Broker.** Own the authenticated connections and verify target identities. Enforce operation-specific argument schemas, response fields and access limits. Bind job authority to the worker channel so copying a job ID grants no access. Keep the provider API private to the broker.
6. **Results.** Return only permitted data. Treat output as untrusted input even after filtering. Reject unexpected fields, limit size and avoid raw error dumps. Logs or database rows may themselves contain sensitive data. Granting access to a result authorizes its disclosure to the connected agent.

A remote broker can keep infrastructure credentials off the laptop when the workers also run remotely. Short-lived client authorization still needs protection. For local deployment, use an OS-protected service identity and authenticated IPC. Keep the broker, policy store and operator controls inaccessible to the agent's account.

## 4. Two execution modes

### Broker mode, the default

An agent can write new logic in Bash, Python, JavaScript or another available runtime. A small worker helper accepts structured JSON over a restricted local channel, so each language can use its existing process or IPC support. Avoid per-language SDK dependencies in the first version.

For example, the same script can collect disk usage, calculate thresholds and format a report across several approved hosts. It asks for one operation per host.

```json
{
  "operation": "host.disk_usage",
  "target": "web-01",
  "arguments": { "mount": "/" }
}
```

The broker checks the mount against policy, connects to the configured target and returns typed fields such as `total_bytes` and `available_bytes`. The script never receives an infrastructure credential. Other examples include a fixed parameterized database report and an HTTP operation restricted to a specific method, host and path. Reject arbitrary shell strings, raw SQL, caller-selected URLs and redirects to unapproved destinations.

The agent can freely change the analysis performed on permitted results. A genuinely new privileged operation requires a reviewed broker adapter or a separately approved injection job.

### Injection mode, disabled until explicitly enabled

Use this for existing tools that must consume an actual secret. Any code in this process can see and disclose it, including through the result channel. Treat the entire approved bundle as trusted. Output filtering and network controls reduce risk but cannot prove secrecy.

**Approval procedure**

1. Capture the proposed files into service-owned immutable storage. Reject path traversal, ambiguous file names, escaping links, special files and mutable dependencies. Capture content and source metadata consistently. Fail on a concurrent change.
2. Record SHA-256 over the exact entrypoint bytes and its source modification time in UTC with the available filesystem precision. Record approval time separately. Build a deterministic bundle digest over paths, contents, executable modes, helpers, manifests, resolved dependencies and the pinned runtime image identity. Define and test the serialization before use.
3. Show the operator the exact snapshot, changes since prior approval, environment, target, requested secret aliases, permitted arguments, runtime, egress and expiry. Require explicit approval from the trusted operator CLI outside MCP. Escape terminal control characters in every untrusted value before display. Store it in protected service state. Never trust an approval file from Git.
4. Bind approval to the reviewed bundle, source identity, entrypoint hash and modification time, runtime, mode, permitted input constraints, client scope, environment, targets, secret aliases, policy revision, approver, approval time and expiration. Link each invocation to the specific approval. Bind one-time approvals to the exact arguments and consume them atomically.
5. On each new run, capture the candidate again and compare all bindings before retrieving credentials. **A changed hash or changed modification time invalidates approval.** The same applies to a changed helper, runtime or permission. Matching timestamps alone prove nothing. Execute the verified immutable snapshot, never reopen a mutable repository path after checking it.
6. Inject only the necessary, preferably short-lived, credential into the isolated job. Prefer a private descriptor or protected memory-backed file when supported. Permit an environment variable only for an explicitly reviewed tool. Exclude command-line secrets, parent environments, persistent files, dumps and unfiltered logs. Destroy the worker and revoke its leases at completion.

**Git caveat.** Git does not preserve the working-tree modification time across checkouts. Use one controlled ingestion location and record the time there. A fresh checkout or a touch can require reapproval even for identical bytes. That conservative behavior is deliberate. If a source has no reliable modification time, block injection until the source policy is resolved.

## 5. Operator authentication and session lifecycle

- **Enrollment.** Bind the first operator through a protected administrative setup path. Register at least one browser-managed passkey and encourage a second authenticator. Require fresh verified authentication to add credentials. Document recovery before enabling real secrets. Recovery must revoke sessions and alert the operator.
- **Unlock.** `twarrant unlock` starts a short-lived sign-in attempt tied to the initiating operator CLI connection and requested environment. Open the system browser at a configured HTTPS origin. Present only the password prompt, passkey ceremony and sign-in result. Let the operator open the same trusted address manually if browser launch fails. Never put passwords, bearer tokens or reusable grants in URLs, command arguments, MCP messages or logs.
- **Authentication page.** Serve one self-contained page with minimal HTML and first-party JavaScript. Use it for authentication, initial passkey registration and necessary reauthentication only. Apply a restrictive Content Security Policy, frame protection, CSRF defenses, no-store responses and strict origin checks. No analytics, third-party assets, saved session tokens in browser storage or privileged management endpoints on the browser interface.
- **Verification.** Require the password and a fresh WebAuthn assertion with user verification. Use an established verifier to validate origin, RP ID, challenge, ceremony type, credential ownership, signature and flags. Challenges must expire, be single-use and bind to the pending attempt. Return success only to the initiating CLI over its authenticated channel. The browser may show a completion message and can then close. Cancellation, timeout or partial authentication leaves the session locked.
- **Password handling.** For local verification, use Argon2id through `node:crypto` with independent random salts, calibrated work factors, bounded concurrency, rate limits and generic errors. An established identity provider is an option if it enforces both required factors. A passkey assertion authorizes a session and does not by itself decrypt vault contents.
- **Work session.** Show the operator which agent identity, environment, operations and expiry they are granting in the CLI. Permit routine low-risk jobs without repeated prompts. Sensitive changes require explicit terminal confirmation. If fresh authentication is required, the page verifies identity only. Recheck the pending change and confirm it in the CLI. A workday grant must never confer unrestricted shell access.
- **Lock.** Atomically stop new work, invalidate outstanding worker grants and pending approvals for that session, cancel queued jobs, terminate active workers, close broker connections and revoke applicable leases. Report incomplete cleanup and retry. A lock cannot undo a completed change or recover a leaked secret. Independent server deadlines must still apply if a laptop sleeps or loses connectivity.
- **Restart.** Start locked. Persist review records separately from live grants. Unlock creates a new scoped session. Keep the secret provider's administrative unseal process independent of daily user login.

## 6. Quantum-resistant encryption policy

The requirement applies to every encryption boundary, including the operator browser, service, workers, vault, backups and infrastructure connections. Track authentication and signatures separately. Never describe the entire product as quantum-safe based on one negotiated transport.

| Boundary | Required behavior for sensitive use |
|---|---|
| Stored data | Prefer an established provider with documented AES-256-GCM authenticated encryption, protected high-entropy keys and compatible key wrapping, backups and recovery. Verify its actual configuration before enabling it |
| TLS traffic | Proposed profile is TLS 1.3 with hybrid X25519MLKEM768 key establishment and AES-256-GCM. Verify peer identity, negotiated group and cipher at each termination. Reject classical-only negotiation before releasing application data |
| SSH | Require an approved post-quantum or hybrid key exchange and verified host identity. Check the effective negotiated method. Review user and host signatures independently |
| Database, HTTP and vault adapters | Verify each hop, including pooled connections, proxies and upstream TLS. Reject plaintext or unverifiable links. An incompatible target remains unavailable for sensitive jobs |
| Key establishment and signatures | Target ML-KEM-768 for key establishment within supported protocols and ML-DSA-65 for TaskWarrant signatures where supported. Verify interoperability before use. Keep the TLS profile above separate from application signing |
| Browser passkeys and signing | Record the actual credential, certificate and software-signing algorithms. Conventional ES256 passkeys provide classical signatures. Do not claim post-quantum authentication from their use |

**Decision for the owner before live deployment.** The proposed interpretation allows a standardized hybrid key exchange with a post-quantum component and treats passkey authentication separately. Confirm whether hybrid exchange is acceptable and whether signatures must also be post-quantum. Until confirmed, keep live credential paths disabled. If post-quantum signatures are mandatory, ordinary classical passkeys alone cannot satisfy that requirement.

Use established protocols and maintained implementations. Never implement a custom handshake or cipher to avoid a dependency. Require evidence that the selected Node.js and OpenSSL build can enforce this policy. Disable live connections when enforcement cannot be verified. Check negotiated connection state and reject unsupported profiles, including on reconnects and resumed sessions. Check compatibility with the actual browser and endpoints early. A provider with an incompatible internal encryption or recovery path cannot be approved by changing only the client.

Keep a compatibility table for each release showing endpoint, software version, protection at rest, negotiated exchange, cipher, identity algorithm, evidence and pass/fail. Use synthetic data for interoperability tests.

## 7. Node.js, TypeScript and dependency policy

Target Node.js 26 LTS and strict TypeScript for the CLI, MCP server and daemon. Target zero third-party runtime packages in the core. Review build tools, test tools and user-script dependencies separately. The initial demonstration should run with Node.js alone after compilation.

### Portability from the first commit

Keep one codebase with small modules and explicit interfaces. Preserve separate security boundaries for the unprivileged CLI, trusted daemon and isolated workers. Build only the modules needed by the current phase.

- **Policy and job logic.** Prefer pure functions over plain data. Pass in the current time, identity, policy and job state explicitly so tests can reproduce a decision. Keep filesystem access, clocks, network calls, database access and process control behind narrow adapters.
- **TypeScript conventions.** Use simple types, composition and explicit construction. Avoid decorators, reflection, complex inheritance, metaprogramming and dependency injection frameworks. Keep Node.js objects such as streams, buffers and exceptions inside adapters.
- **External interfaces.** Document CLI arguments, exit codes, stdout and stderr, MCP tool arguments and results, stable error codes, IPC framing, cancellation and retry behavior. Track the upstream MCP revision separately from the TaskWarrant contract version. Use JSON examples that any implementation can read.
- **Data formats.** Version configuration, policies, script manifests and audit records. Define field types, required values, timestamp precision, integer ranges and handling of unknown fields. Document the exact bundle bytes used for hashing and the provider or standard format used for encrypted data. Keep synthetic compatibility examples free of real credentials.
- **SQLite.** Keep explicit parameterized SQL and ordered, versioned migrations in source control. Test upgrades against a disposable database from the previous supported schema. Keep storage independent of JavaScript object serialization.
- **Scripts.** Preserve the worker request and response format so existing scripts can run unchanged. Document interpreter requirements separately from the TaskWarrant implementation language.

For each contract change, update its examples and tests together. Preserve supported behavior or provide a versioned migration with release notes. Reject unsupported policy versions before granting access.

### Proposed layout after the repository review

| Path | Purpose |
|---|---|
| `src/cli.ts`, `src/mcp/` | Operator CLI and unprivileged MCP stdio adapter |
| `src/daemon.ts` | Service entry point with separate operator and client interfaces |
| `src/auth/` | Authentication-only page and server-side password and WebAuthn verification |
| `src/storage/` | SQLite schema, migrations and parameterized access for service metadata |
| `src/policy/`, `src/session/` | Deny-by-default decisions, grants and lock lifecycle |
| `src/bundle/`, `src/approval/` | Snapshot, change detection and protected approvals |
| `src/broker/`, `src/provider/` | Operation adapters and private credential access |
| `src/runner/` | Disposable worker interface and enforcement |
| `src/audit/`, `src/transport/` | Safe event records and verified communication |
| `contracts/v1/` | Versioned descriptions of public behavior, message formats and error codes |
| `tests/fixtures/v1/` | Portable input and expected-output data, including rejected requests |
| `tests/unit/`, `tests/integration/`, `tests/security/` | Pure logic tests, executable-level checks and security regression cases |
| `docs/` | Decisions, threat model and compatibility notes |

Keep scripts in a separate repository. Protect real policy, enrollment data, approvals, audit storage and secrets through OS identities and permissions. Source directory boundaries alone provide no isolation.

### Internal implementation and external boundaries

| Area | Implementation |
|---|---|
| CLI, prompts and configuration | `node:util.parseArgs`, `node:readline` and strict JSON validation |
| MCP and policy | Implement the required JSON-RPC subset, warrant checks, job state and approval rules in TypeScript. Test protocol compatibility |
| Local communication | `node:net` with permission-restricted Unix sockets or Windows named pipes. Verify peer identity independently |
| Broker and process supervision | `node:https`, `node:tls` and `node:child_process` with explicit arguments. Use OS isolation for hostile jobs |
| Integrity and audit | `node:crypto` for hashes and signatures, `node:sqlite` for protected records, redacted JSON Lines for export |
| External components | Use system OpenSSH, restricted database clients or reviewed drivers, an established secret provider and a reviewed WebAuthn verifier. Review dependencies before adoption |

### Build rules

1. Pin a supported Node.js 26 LTS patch release and npm version from verified sources at implementation time. Prefer `node:util` for option parsing, `node:http` and `node:https` for HTTP, `node:crypto` for hashing and `node:test` with `node:assert/strict` for tests. Use an explicit upstream MCP revision and test the required subset with real clients.
2. Use strict TypeScript and compile to JavaScript for npm distribution. Prefer an existing reviewed compiler toolchain. If needed, pin `typescript` and `@types/node` as development-only dependencies and review the full transitive tree. Native type stripping alone does not check types. Map npm’s `bin` entries to the compiled JavaScript executables, each with a Node.js shebang.
3. For each external exception, document the reason, alternatives, exact version, source, full dependency graph, license, checksums, security review, owner and update plan. Prefer an established, reviewed security library or identity provider over implementing WebAuthn or cryptography from scratch.
4. Commit the lockfile. Build in an isolated workspace with no production credentials. Review install hooks, generated files, static assets, CI actions and release tools. Pin worker runtimes and dependencies by digest. Never install packages during a job.
5. Inspect the packaged files, generate a dependency inventory, checksums and verifiable release provenance. Verify updates before installation. Keep updates explicit.

### Suggested offline checks after initialization

The example assumes a clean Linux or WSL workspace, an approved local npm cache, a committed lockfile and a reviewed development compiler. Configure TypeScript to emit `dist/src/cli.js` and compiled tests under `dist/tests/`. Adapt paths to the conventions selected in Phase 0. Keep network isolation in force.

```bash
node --version
npm --version
npm ci --include=dev --offline --ignore-scripts --no-audit --no-fund
npm ls --omit=dev --all
node ./node_modules/typescript/bin/tsc --project tsconfig.json --noEmitOnError
node --test "dist/tests/**/*.test.js"
node dist/src/cli.js --help
npm pack --dry-run --offline --ignore-scripts
```

Fail CI on unreviewed changes to the lockfile, toolchain or package inventory. Verify that the runtime tree is empty for Phase 1. Test the packed CLI in a clean environment without development tools and check that stdio carries only MCP messages.

## 8. CLI and MCP usage

These commands illustrate an operator starting a shared work session. The service authenticates each client independently. CLI labels select previously configured profiles.

```bash
twarrant unlock --environment homelab --profile operator --ttl 8h
twarrant status
twarrant approvals list
twarrant approvals review job-42
twarrant approvals approve job-42
twarrant audit
twarrant lock
```

Only `unlock` and authentication challenges open the browser. The approval commands show the exact job and request confirmation on the operator terminal. Reject an approval if the reviewed snapshot or arguments change.

The optional alias makes `tw status` equivalent to `twarrant status` in an interactive shell. The agent client launches a separate, unprivileged process using the actual executable. This example uses a generic MCP configuration shape. Adapt it to the actual client's supported configuration format.

```json
{
  "mcpServers": {
    "taskwarrant": {
      "command": "twarrant",
      "args": ["mcp", "--environment", "homelab"]
    }
  }
}
```

Expose a small stable surface instead of adding a new MCP tool for each script.

| MCP tool | Purpose |
|---|---|
| `operations_list` | Discover allowed operation names and argument schemas |
| `jobs_plan` | Resolve a script snapshot, requested grants and expected approvals without side effects |
| `jobs_run` | Submit a plan with an idempotency key and revalidate all bindings |
| `jobs_status` | Retrieve the caller's job state and permitted result |
| `jobs_cancel` | Cancel an authorized job and begin cleanup |

A plan never grants permission. Return structured states such as `locked`, `denied`, `approval_required`, `running`, `succeeded`, `failed` and `cancelled`. Keep stdout reserved for MCP. Restrict diagnostics to safe error codes and correlation IDs. Treat duplicate JSON keys, unknown security-sensitive fields and oversized inputs as invalid.

**Audit events** should include time, event ID, operator and client identity, environment, job and approval IDs, bundle and policy versions, operation, target alias, decision, safe reason code and cleanup outcome. Avoid raw arguments, stdout, stderr, credentials and bearer tokens. Protect audit storage from workers. Block privileged starts if the required audit event cannot be recorded. Never block an emergency lock on logging.

## 9. Delivery sequence and acceptance tests

| Phase | Deliverable | Exit condition |
|---|---|---|
| 0 · Review | Repository comparison and proposed decisions | Document the selected conventions and resolve blockers to Phase 1 |
| 1 · Synthetic demonstration | Node.js CLI written in TypeScript, MCP stdio, in-memory policy, fake broker and fixture-only runner | A real MCP client can request one synthetic disk report. Locked, unauthorized and cancelled jobs are covered by tests. No shell, external services or real credentials |
| 2 · Operator controls | Minimal authentication page, password plus passkey, identity-bound grants, CLI lock and SQLite audit | Wrong origin, replay, missing factor, expired session and cross-client access all fail |
| 3 · Isolated execution | Immutable bundles, worker isolation and per-job broker channel | Two languages can request the same synthetic operation. Unauthorized host, network and filesystem access fails |
| 4 · First live adapter | Verified provider and one restricted read-only test target | Transport, identity, isolation, cleanup and logging checks pass. Owner resolves the cryptography decisions first |
| 5 · Approved injection | Terminal review, protected approvals and short-lived credential delivery | All change-detection, race and cleanup tests below pass using synthetic secrets before any live injection |
| 6 · Distribution | Compiled npm package, deployment profiles, recovery and update procedure | Clean installation, upgrade, rollback, restore and revocation tests pass |

### First milestone for the agent

Build the smallest end-to-end example using synthetic data. Keep test authorization in the test harness or an explicitly selected demo profile, with no route to real adapters. Do not expose unlock or approval tools to the agent.

1. Make `twarrant --help` and `twarrant version` work offline. Provide a clear way to run the local demo with `twarrant mcp --environment demo`.
2. Connect a test client over stdio. List the permitted operations, plan and run `host.disk_usage` for the fixture `web-01`, then read the result. Use deterministic data for the root mount.
3. Prove that a locked session, a different target and an unknown operation cannot reach the fake broker. Test cancellation and retrying an idempotency key. Verify that only MCP messages appear on stdout.
4. Include the exact command to reproduce the demo and the test results. Distinguish an in-process test, a subprocess stdio test and a real MCP client check. Record any unverified integration.

### Phase 1 compatibility check

Start with `contracts/v1/host.disk_usage.md` and `tests/fixtures/v1/host.disk_usage.json`. Cover an allowed request for `web-01`, a locked session and an unauthorized target. Record synthetic inputs, expected decisions, response fields and whether the fake broker should be called. Express variable IDs and times as explicit matching rules. Compare parsed JSON values so whitespace and property order do not affect results.

Let the integration runner accept a trusted executable path and argument list. Test through the same MCP stdio interface a client uses. Keep the broker call-count assertion in a separate internal test. A future implementation should be able to run the same external checks by changing only the executable under test.

### Tests that must survive refactoring

- [ ] The compiled CLI passes the versioned success and denial fixtures without the integration runner importing application code.
- [ ] A supported configuration, script manifest and SQLite database from an earlier release remain usable after migration. Unsupported policy versions fail closed.
- [ ] The browser can authenticate but cannot approve a job, issue a warrant, read the audit log or change policy. MCP cannot invoke operator functions.
- [ ] A completed browser challenge unlocks only the initiating CLI session. A different CLI, expired challenge, cancelled flow or replay cannot claim the result.
- [ ] The CLI renders proposed operations and script diffs safely even if untrusted text includes terminal escape sequences.
- [ ] An agent edits a manifest to request a broader grant. The service denies it before contacting the provider.
- [ ] A valid job identifier is replayed by another client or environment. No data or authority crosses the boundary.
- [ ] A script changes while keeping its timestamp. Approval fails. Touching an unchanged script also invalidates it.
- [ ] A helper, dependency, runtime, target, policy or permitted argument constraint changes. The service requires fresh review.
- [ ] A file is swapped after verification. Only approved immutable bytes can execute. A symlink cannot escape the bundle.
- [ ] Two callers race to consume a one-time approval. At most one execution starts.
- [ ] A malicious job attempts to read host files, use a different worker's grant or reach an unapproved network destination. Enforcement blocks it.
- [ ] A synthetic secret appears in an error or diagnostic. The agent result and audit log omit it. This test detects accidental leaks and cannot establish confidentiality against a malicious approved injection script.
- [ ] An endpoint negotiates a disallowed profile. The connection is rejected before sensitive application data is sent.
- [ ] The operator locks during an active job, the laptop disconnects or the service restarts. No new work starts under expired authority. Failed cleanup remains visible.
- [ ] A clean offline build has exactly the reviewed dependencies. An unreviewed module or toolchain change fails CI.

### When to reconsider the implementation language

Ship the TypeScript version for daily use first. Use real operational feedback to improve security, reliability and usability. Revisit Go only if measured startup time, memory use, deployment friction or maintenance costs justify a rewrite. Record the baseline and the improvement required before committing to a port.

A Go port would replace application code. Reuse the contracts, SQL migrations, script repository, documentation, fixtures and external tests. Before switching, compare both executables against the same cases, exercise upgrade and rollback on synthetic data, and verify that denials, approval invalidation and session revocation remain effective.

## 10. Primary references for implementation

Recheck the chosen versions during Phase 0 and before enabling real credentials.

- [MCP transports](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports)
- [Node.js TypeScript support](https://nodejs.org/api/typescript.html), [test runner](https://nodejs.org/api/test.html) and [TLS API](https://nodejs.org/api/tls.html)
- [Node.js SQLite](https://nodejs.org/api/sqlite.html), [cryptography](https://nodejs.org/api/crypto.html) and [NIST FIPS 204 for ML-DSA](https://csrc.nist.gov/pubs/fips/204/final)
- [npm clean installs](https://docs.npmjs.com/cli/v11/commands/npm-ci/) and [package metadata](https://docs.npmjs.com/cli/v11/configuring-npm/package-json/)
- [WebAuthn Level 3](https://www.w3.org/TR/webauthn-3/), [NIST authentication guidance](https://pages.nist.gov/800-63-4/sp800-63b.html) and [OWASP password storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
- [NIST FIPS 203 for ML-KEM](https://csrc.nist.gov/pubs/fips/203/final), [NIST AES standard](https://csrc.nist.gov/pubs/fips/197/final) and [OpenSSH post-quantum guidance](https://www.openssh.org/pq.html)
- [OpenBao token and lease behavior](https://openbao.org/docs/concepts/tokens/) and [dynamic database credentials](https://openbao.org/docs/secrets/databases/)

**Next action for the agent** — review the selected repositories first, then implement and test the synthetic demonstration in Phase 1.
