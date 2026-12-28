# TaskWarrant

*Delegate authority. Keep your secrets.*

TaskWarrant will let an AI agent write reusable scripts and run them against
infrastructure within limits a person sets. A **warrant** is a time-limited
grant for named operations on named targets, and a trusted service checks it on
every call. Credentials stay with the service.

**Status: early.** Only `twarrant --help` and `twarrant version` can be used. The
service that decides about requests and runs jobs exists and is tested against
synthetic targets, but nothing starts it yet: there is no MCP server, no sign-in
and no real target. Do not use it to protect
anything.

## Try it

Needs Node 26.15.1 or a later 26 (`.nvmrc`).

```sh
npm ci
npm run build
node dist/cli/index.js --help
```

## Read on

- [Roadmap](docs/roadmap.md): what gets built, in which order
- [Design](docs/design.md): decisions and reasons
- [Project brief](docs/project-brief.md): the full specification
- [Development](docs/development.md): commands, tests, guards, dependencies
