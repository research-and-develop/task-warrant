# TaskWarrant

*Delegate authority. Keep your secrets.*

TaskWarrant lets an AI agent write reusable scripts and run them within limits a person sets. You read a script once and trust
it. A **warrant** is a time-limited grant to run trusted scripts on named targets, and a service checks it on
every call and gives the script the login and the secrets of that server. The agent never sees them.

**Status: early.** AI agents can connect over MCP and run the scripts that you trust, on your servers too. You decide with a password and a code who may work and how
long, lock everything, and look up later what each agent did. Logins and secrets are encrypted, and so is their [backup](#backup).
**Not finished yet:** [a program under your own account](docs/threat-model.md#by-a-neighbour-under-the-same-account) that sets out to get them can, while it is unlocked.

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
node dist/daemon/index.js
```

`clients add` prints the command that connects that agent. Copy it into another terminal,
once, and start a new session of the agent. For Claude Code it looks like this:

```sh
claude mcp add --scope user taskwarrant-demo -- node "/path/to/task-warrant/dist/cli/index.js" mcp --client claude
```

Then choose a password and scan the QR code with your authenticator app, once, and let them
work, for eight hours:

```sh
node dist/cli/index.js setup
node dist/cli/index.js unlock claude codex
```

The next time `unlock` alone proposes the same agents, and `--all` takes all of them. If an
old Git Bash says that there is no terminal, put `winpty` in front.

**In the browser instead:** press Enter at `Password`, and a page opens on your own computer,
where your password manager can help. It shows the same two words as the terminal, or asks you to type them when the password or the second factor
is about to change. Sign in, and go back to the terminal. **Never sign in on a page that you didn't just open yourself.** For a fingerprint, a face or a PIN instead of the code, add a
passkey once:

```sh
node dist/cli/index.js second-factor add laptop
```

### Scripts

Agents can run only scripts that you have read and trusted. Let an agent write them: `twarrant help scripts` tells it how. A script says in its
first lines what it needs ([the standard](contracts/v1/scripts.md)):

```sh
#!/usr/bin/env bash
# twarrant: disk-report
# about: Which disks of a server are nearly full
# changes: nothing

df -h
```

```sh
node dist/cli/index.js scripts <folder>
node dist/cli/index.js trust <folder>
node dist/cli/index.js try disk-report
```

`scripts` checks them, `trust` shows them to you and asks, and `try` shows what an agent will get. Every change of a script needs `trust` again, and then
counts at once.

### Servers

Scripts run **on your computer**. To let them work on a server, add it. For scripts that need none, a name is enough:

```sh
node dist/cli/index.js servers add web-01 deploy@203.0.113.5
node dist/cli/index.js servers add this-pc
```

The first shows which server answers there, makes a key only for it, gives you one line to paste on the server, and tries the login. With `--new-user` it gives you a
block that makes a user of its own there, with `sudo`. A script that says `# login: ssh` then gets in with `ssh "$TWARRANT_TARGET"`, and never sees the key.

If a script asks for a secret, such as `DB_PASSWORD`, set it for the servers it runs on. You type the value, hidden:

```sh
node dist/cli/index.js secrets set DB_PASSWORD web-01
```

It also asks until when the value works. Two weeks before that day `unlock` begins to remind you. `never` is an answer too.

**To get to know a server and make it safer,** four scripts come with TaskWarrant. Read and trust them, and ask an agent: "Get to know web-01, and tell me whether it is safe."

```sh
node dist/cli/index.js trust library
```

`study-server` and `check-server` only read. `secure-logins` ends logins with a password, and takes itself back if nobody can log in any more. `automatic-updates` lets the server
install its security updates. With many servers ask: "Which of my servers are not safe?" The two that read run on all of them in one go. They are for Ubuntu, Debian, Alpine, Fedora, Rocky and Alma.

### Backup

Switch it on once, with a folder that is not only on this computer, such as one of OneDrive, or a stick:

```sh
node dist/cli/index.js backup on "/path/to/a/folder"
node dist/cli/index.js backup check
```

It shows a **recovery key**, once. Keep it in your password manager or on paper, and not in that folder: whoever has both has your servers. From then on every change of your servers and secrets goes
there, encrypted. `backup check` proves that your key opens the newest copy.

**On a new computer, or after a lost password:** if there is a folder `.taskwarrant` in your home, stop `twarrantd` and rename it. Start `twarrantd`, run `setup`, and then

```sh
node dist/cli/index.js restore "/path/to/a/folder"
```

It says what comes back, and what would be lost, before anything happens. Your agents and trusted scripts are not in it: add and trust them again.

### Work

Now unlock, and ask an agent to run `disk-report` on `this-pc`. An unlock opens every trusted script. For less than that there is `unlock --read-only`, and
`unlock --only disk-report`, and `unlock --on web-01,'db-*'` opens only some servers.

Meanwhile, from any terminal:

```sh
node dist/cli/index.js status
node dist/cli/index.js audit
node dist/cli/index.js notices --follow
node dist/cli/index.js lock
```

`audit` shows what each agent did and was refused, also after a restart. `notices --follow` stays open and tells
what you should know of, such as a wrong code with the right password. After a lock,
`unlock` again to go on. For a quick try without a service or a key, use `mcp --environment demo` instead of
`mcp --client <name>`: it has made-up scripts and runs nothing.

**Codex asks you before each job.** That is right: the same tool also starts
scripts that change something. Once you trust the warrants more than the question, for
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
