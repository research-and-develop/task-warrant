# TaskWarrant

*Delegate authority. Keep your secrets.*

TaskWarrant will let an AI agent write reusable scripts and run them against
infrastructure within limits a person sets. A **warrant** is a time-limited
grant for named operations on named targets, and a trusted service checks it on
every call. Credentials stay with the service.

**Status: early.** An AI agent can connect over MCP and run one operation, a disk
report, on made-up servers. There is no sign-in, no vault and no real target yet. Do
not use it to protect anything.

## Try it

Needs Node 26.15.1 or a later 26 (`.nvmrc`).

```sh
npm ci
npm run build
node dist/cli/index.js --help
```

To let an agent try the demo, add an MCP server with the command `node` and the
arguments `<this folder>/dist/cli/index.js mcp --environment demo`. In Claude Code:

```sh
claude mcp add taskwarrant-demo -- node "$PWD/dist/cli/index.js" mcp --environment demo
```

Then ask it for the disk usage of `web-01`. Its other servers are `slow-01`, which
never answers, and `broken-01`, which fails. All of it is synthetic.

## Read on

- [Roadmap](docs/roadmap.md): what gets built, in which order
- [Design](docs/design.md): decisions and reasons
- [Project brief](docs/project-brief.md): the full specification
- [Development](docs/development.md): commands, tests, guards, dependencies
