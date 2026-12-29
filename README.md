# TaskWarrant

*Delegate authority. Keep your secrets.*

TaskWarrant will let an AI agent write reusable scripts and run them against
infrastructure within limits a person sets. A **warrant** is a time-limited
grant for named operations on named targets, and a trusted service checks it on
every call. Credentials stay with the service.

**Status: early.** AI agents can connect over MCP and run one operation, a disk
report, on made-up servers. You decide with a password and a code who may work and how
long, lock everything, and look up later what each agent did. There is no vault and no
real target yet. Do not use it to protect anything.

## Try it

Needs Node 26.15.1 or a later 26 (`.nvmrc`).

```sh
npm ci
npm run build
node dist/cli/index.js --help
```

### With your agents

Give each agent a key, then start the service in a terminal of its own and leave it open:

```sh
node dist/cli/index.js clients add claude
node dist/cli/index.js clients add codex
node dist/daemon/index.js --environment demo
```

Tell the agents where it is, in another terminal:

```sh
# Claude Code
claude mcp add taskwarrant-demo -- node "$PWD/dist/cli/index.js" mcp --client claude
# Codex
codex mcp add taskwarrant-demo -- node "$PWD/dist/cli/index.js" mcp --client codex
```

(Replace `$PWD` by this folder if you are elsewhere.) Choose a password and scan the QR code
with your authenticator app, once. Then let them work, for eight hours:

```sh
node dist/cli/index.js setup
node dist/cli/index.js unlock claude codex
```

The next time `unlock` alone proposes the same agents, and `--all` takes all of them. If an
old Git Bash says that there is no terminal, put `winpty` in front.

Now ask an agent for the disk usage of
`web-01`. The other servers are `slow-01`, which never answers, and `broken-01`, which
fails. All of it is synthetic. Meanwhile, from any terminal:

```sh
node dist/cli/index.js status
node dist/cli/index.js audit
node dist/cli/index.js lock
```

`audit` shows what each agent did and was refused, also after a restart. After a lock,
`unlock` again to go on. For a quick try without a service or a key, use `mcp --environment demo` instead of
`mcp --client <name>`.

**Codex asks you before each job.** That is right: the same tool will one day start
things that change a server. Once you trust the warrants more than the question, for
example because the agent works while you are away, allow it in
`~/.codex/config.toml`:

```toml
[mcp_servers.taskwarrant-demo.tools.twarrant_jobs_run]
approval_mode = "approve"
```

TaskWarrant still checks every call, whatever you allow there.

## Read on

- [Roadmap](docs/roadmap.md): what gets built, in which order
- [Design](docs/design.md): decisions and reasons
- [Project brief](docs/project-brief.md): the full specification
- [Threat model](docs/threat-model.md): who could attack it, what stops them, and what doesn't yet
- [Development](docs/development.md): commands, tests, guards, dependencies
