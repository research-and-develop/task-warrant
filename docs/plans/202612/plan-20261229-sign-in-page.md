---
type: plan
title: Sign-in on a page
status: complete
created: 2026-12-29
updated: 2026-12-31
scope: [sign-in, page, service, cli, security]
related: [roadmap, design, threat-model, plan-20261229-terminal-sign-in]
---

# Plan: Sign-in on a page

**Goal:** you press Enter instead of typing the password, your browser opens a small page on
your own computer, and you sign in there with the help of your password manager and,
if you like, a passkey: a fingerprint, your face, a PIN or a key instead of a code.
**Roadmap:** phase 2, plan 4

## Starting point

`twarrant unlock` asks in the terminal, and the service checks (`src/daemon/desk.ts`,
`src/sign-in/`). The second factor is a code from an app, or a recovery code. The offer,
Enter and the audit log don't care how somebody signed in. The file of the sign-in is
version 1, and a file of a later version looks damaged to it (`src/sign-in/sealed-file.ts`).

## What was tried

On 2026-12-29, with Node 26.15.1, Chrome and Edge on Windows, and their built-in test
passkey:

- **Passkeys work on `http://localhost`,** with any port, and without a certificate. They don't
  work on `http://127.0.0.1`: the browser refuses the name.
- **A passkey belongs to the name `localhost`, not to us.** A page on another port got a valid
  signature from our passkey. But the browser writes the address of the page into what is
  signed, so that the service can refuse it.
- **`localhost` is two addresses.** With only `127.0.0.1` held by us, another program took `::1`
  and the browsers on Windows went to that one. With both held, nobody else got them, and
  a program that took "all addresses" got nothing.
- **Node can check it alone:** the browser hands over the public key in a format that
  `node:crypto` reads, and `crypto.verify` accepts the signature.
- **Windows and WSL don't see each other's ports:** a program in WSL took a port that a Windows
  program already had, without an error, and the browser on Windows went to the Windows one.
- **Node ends a silent connection only after 30 seconds,** also when 5 are set, unless
  `connectionsCheckingInterval` is set too.

**Not tried:** Firefox, Windows Hello and other real passkeys, password managers. Users report
that 1Password and Bitwarden did not offer passkeys on `localhost`; the browser's own did.
Bitwarden documents that it fills in passwords without looking at the port, unless it is
told to.

## Decisions

Agreed earlier: the page signs in and does nothing else; the offer and Enter stay in the
terminal; a passkey doesn't need a code from an app; the page can't be reached from
another machine.

Confirmed by the owner on 2026-12-29:

1. **Enter alone at `Password:` opens the page.** No option to remember, and typing the password
   works as before. After the page you go back to the terminal, see what opens, and press
   Enter. The page can't open anything by itself, because an agent may be able to steer
   your browser.
2. **A passkey comes beside the app, not instead of it.** You can have several, and take each
   away again, the app too, as long as the app or one passkey is left. Over SSH there are
   no passkeys: without the app it then takes a recovery code. `second-factor new`, for a lost
   phone, starts the whole second factor afresh: it takes away the passkeys too, after
   naming them, because they may have been on that phone.
3. **We check passkeys with about 150 lines of our own** on top of `node:crypto`, although the brief
   wants an established library. The usual one brings a tree of packages into the
   process that will hold your secrets. The cryptography stays Node's; ours are the
   comparisons around it. Once, while building, it is compared with that library, as the QR
   code was.
4. **One fixed address, held as long as the service runs:** `http://localhost:27613`. A password
   manager needs the same address each time, and nobody else can put a page there
   meanwhile. The brief wants HTTPS. No certificate here: the traffic never leaves the computer, and a
   self-made one teaches you to click warnings away. If the port is taken, the service
   starts without a page and says so; `--page-port` chooses another, or `none`. In WSL
   it is 27614, or it could silently share the address with a service on Windows.
5. **Changed on 2026-12-30, see [below](#changes-while-building): a link that works once, instead of a
   number.** Until then: **you type two digits from the terminal into the page.** The page never shows them. A
   program could start a sign-in of its own and open the page for you, or push itself in
   between: then your number is wrong, and nothing happens. It costs you two keys each
   time. Only comparing the numbers is easier, but a program can ask again and again until
   it has the same one as you.

## What you see

```
$ twarrant unlock
Password, or Enter for the page in your browser:

Page     http://localhost:27613
Number   47

Type the number there. Ctrl+C stops it.
```

The page, light or dark as your system is:

```
            TaskWarrant
        Unlock from a terminal

   Number     [    ]   your terminal shows it
   Password   [                    ]
   Code       [        ]  [ Sign in ]
              or  [ Use a passkey ]
```

Then it says "Go back to your terminal", and the terminal goes on with the offer as always. After a
wrong number the terminal shows a new one, at most three times.

| Command | Does |
| --- | --- |
| `twarrant second-factor` | after a sign-in, lists what there is: the app, passkeys with their names and dates, how many recovery codes |
| `twarrant second-factor add <name>` | signs in on the page and adds a passkey there |
| `twarrant second-factor remove <name>` | takes a passkey away; `remove app` the app. Not the last one: that is `off` |
| `twarrant second-factor new`, `off` | as today, and both take away all passkeys |

**The second factor is on** as long as there is the app or a passkey. Without the app the terminal
takes the password with a recovery code, or Enter for the page, and says so. Recovery codes
stay when the app goes.

As every change, `add` and `remove` lock. `app` can't be the name of a passkey.

## Shape

```
twarrant unlock ── pipe ── one connection ──┐
       │ opens                              ├── src/sign-in
your browser ── http://localhost ── src/page┘
```

| Folder | May import | Built-ins | Holds |
| --- | --- | --- | --- |
| `src/page/` | `src/core`, `src/kit` | `node:http`, `node:fs` | the listener, its rules for requests, and the page, with HTML and style as text in `.ts`. It is handed what to call, and knows no service |
| `src/page/browser/` | nothing | none, but the types of a browser | the script of the page, compiled by a `tsconfig` of its own |
| `src/opener/` | nothing | `node:child_process` | starts the browser and nothing else, so that no other part of the command can start programs |
| `src/sign-in/passkey.ts` | as `src/sign-in` | `node:crypto` | the check of an answer, over bytes |

The service has the listener, not the command. Then the address belongs to the service, and it
alone says what the page shows and which address is right. In the protected mode that is
what an agent can't imitate while the service runs.

So `src/local` is no longer the only way to a socket, and the guards that forbid `fetch` and types
of a browser get an exception for `src/page/browser/` alone.

**Opening the browser:** the system's own opener by its full path, with our fixed address and
nothing else, apart from our terminal. On Linux only where there is a desktop, because
`xdg-open` may start a browser in the terminal that is asking. `BROWSER=none` leaves it to you.

**New calls on the operator's pipe:** `page` begins an attempt for a purpose and gives address
and number; `page_result` waits at most 30 seconds and says `waiting`, or answers like
`sign_in`; `passkey` begins to add one, `remove_factor` and `factors` do what they say.

**An attempt is one object** in the service, for one connection and one purpose:

1. **Begun** by `page`. It remembers from this moment whether a lock came, not from when the
   answer comes. There is one at a time, for two minutes; a newer one, a lock and the end of
   the connection end it.
2. **The number** is checked before anything else, and counts once. Wrong, the attempt is over. Right, the page
   gets a **ticket**, 32 random bytes that only this page holds in memory, with the ids of the
   passkeys and a challenge. Everything after needs the ticket, and before it the page
   learns nothing but "somebody signs in".
3. **The answer:** password, and code or passkey, sent together; the reply doesn't say which was
   wrong. One at a time, others are refused and not queued. Three wrong ones end it.
4. **Signed in:** the connection has the grant at once, not when it asks next. While it waits it
   counts as signed in, or eight other connections of a program would push it out.

**Adding a passkey** goes on with the same page and ticket: signed in; the terminal says what will
be locked, and you press Enter; the page, which has waited with a request of its own, makes the
passkey; the page uses it once with a new challenge; it is recorded and written. Ten
minutes for all of it, and until its end nothing is changed. So a passkey that doesn't work is
never kept, and no other program can hand in its own. `add` always signs in on the page, never in
the terminal: otherwise whoever guesses the two digits could hand in a passkey without the
password. Each passkey gets a random user number, or a second one
could replace the first in the same password manager. The computer is in its name,
because all of them are called `localhost`.

**The ids are in the open part of the file.** They are random numbers. The page must know them
before the password is checked, or it would have to say that the password was right.

**The check of a passkey,** each with a test that breaks it: the type of the answer; our
challenge, 32 random bytes, used once, whether right or wrong; the address with
its port, exactly; not inside another page; the name `localhost`; present **and** verified by
fingerprint, face or PIN; an id that is in the file; the signature by the key from the
**sealed** part. Fields that we don't know are ignored here, as the standard asks: Chrome
sends one on purpose. ES256, Ed25519 and RS256, the last for older Windows Hello; which one,
says the sealed part and not the answer.

**No counter against copies.** Synced passkeys always send zero, and every answer counts once
anyway.

**Wrong and paused:** a wrong passkey with the right password has a count of its own, in the file
and at the next sign-in. It causes no pause, because it can't be guessed, and works during one.

**Versions.** The file becomes version 2 when the first passkey is added, and is version 1 again
without any. So whoever goes back to an older TaskWarrant without a passkey still gets in; the
older one calls a version 2 "damaged" and advises to delete it. From now on a file of a later
version says so. The audit log becomes version 3, because version 2 refuses values that it
doesn't know: `passkey` as a factor, `wrong_passkey`, and the changes `passkey_added`,
`passkey_removed`, `app_removed`. A log of version 2 keeps its failed sign-ins when it is read:
today "old" means that it has none.

## Requests

Every web page you visit can send requests to `localhost`. So:

- Only `GET` for the page, its script and its style, and `POST` for the number, the answer and the
  steps of a passkey. All else is 404, without a name.
- `Host` must be exactly ours, against names that are pointed at this computer. For
  `127.0.0.1` there is a link to the right address.
- Every `POST` needs `Sec-Fetch-Site: same-origin`, our `Origin`, `application/json`, at most 8 KB and
  no duplicate keys, and all but the number need the ticket.
- Never a header that lets another page read an answer. No cookie, nothing kept in the browser,
  `no-store`, nothing secret in an address.
- A strict content policy: only our script and style, requests only to us, no frames.
- At most 16 connections over both addresses together, 5 seconds for a request, also a silent one,
  and all are cut when the service stops. Whoever uses them all up blocks the page, never
  the terminal and never a lock.
- Both addresses, or no page. An address that this computer doesn't have at all is no problem:
  nobody else can take it either.

## Security

| Attack | Then |
| --- | --- |
| A website you visit talks to the page | refused, by `Host`, `Origin` and `Sec-Fetch-Site`, and it can't read answers |
| A false page on another port, with your passkey | the signature names that port, and is refused. The password is known, though, and a password manager may fill it in there: many ignore the port. The docs say how to tell it |
| Another program takes `::1` or the port first | both addresses or no page. The terminal says that there is none |
| An answer is sent again, or to another attempt | the challenge counts once, for one attempt |
| An agent starts its own `unlock` and opens the page for you, or replaces your attempt | your terminal's number is wrong there. **Not stopped** if you type a number that the agent told you |
| A program sends its own passkey while you add one | it has no ticket |
| A program of your account steers the browser, reads its memory, or is an extension | **not stopped:** it sees the password and can wait for the next real sign-in. A passkey still takes your finger each time |
| Somebody deletes your passkey for `localhost`, as any page on `localhost` can ask for | the app or a recovery code. It gives nothing |
| Another account on the same computer opens the address | it sees that somebody signs in, nothing else. It can spoil an attempt with a wrong number, not use one |

**A web page that you develop** on `https://localhost` can tell the browser to use only HTTPS for that
name, on every port. Then our page doesn't load. The docs say how to undo it.

**Not better than before:** in the simple mode a program can still stop the service, take the port
and ask for your password. The passkey then helps: its answer is for a challenge that no
service will accept.

## Tasks

- [x] **1. Real browsers and managers** (first: it may change decision 2 or 4)
  - Do: a small page outside `src/`, tried with Firefox, Windows Hello and the owner's own
    password manager, also whether it fills in on another port; the headers that each browser
    sends; a `localhost` that wants HTTPS; a service in WSL with the browser on Windows
  - Proof: a table in this plan of what works. The owner touches the sensor once
- [x] **2. The check of a passkey**
  - Files: `src/sign-in/passkey.ts`, `judge.ts`, `sealed-file.ts`, `new-factor.ts`
  - Proof: each comparison broken in turn; answers that Chrome made as fixtures; the same
    verdict as the library in npm on changed answers; a file of version 1 is read and
    rewritten, killed in between it is whole; the last factor can't be removed; without the app the
    password alone opens nothing, which today's `judge.ts` would allow
- [x] **3. The listener and the page**
  - Files: `src/page/`, `src/opener/`, the `tsconfig` files, `scripts/build.ts`, guards for layers
    and `fetch`
  - Proof: every rule under Requests with a raw connection; both addresses or none; slow, huge,
    half and silent requests; a lock during 16 hanging connections is as fast as without
- [x] **4. Service and commands**
  - Files: `src/daemon/`, `src/link/`, `src/cli/`, `src/audit/`, `contracts/v1/`
  - Do: the calls; Enter for the page; opening the browser, or only the address when that
    fails; the new `second-factor` commands
  - Proof: contract cases; a lock, a lost connection, a newer attempt and a timeout at each
    step; a program that races the page with requests of its own,
    without a browser; a log of version 2 is opened, continued and read
- [x] **5. All of it in a browser:** Chrome or Edge without a window, steered over its own protocol, no
  package, on Windows and Linux and on GitHub. So `npm run check` needs one of them: Windows
  always has Edge
  - Do: every service in a test gets a free port with `--page-port 0`, or it would meet the owner's
    own, and `BROWSER=none`
  - Proof: password and code; add a passkey and unlock with it; a false page on another port
    gets nothing; the page inside a frame stays empty; keyboard alone is enough
- [x] **6. Try to break it:** each check removed in turn; random requests; `npm run clients`; a
  reviewer who didn't write it
- [x] **By the owner:** add a real passkey, unlock with it, and let the password manager fill in
- [x] **Docs:** contracts, design, threat model, `README.md`, `AGENTS.md`
- [x] **Roadmap review:** pending plans and phases checked against what was learned

## What task 1 found

| Tried on 2026-12-29 | Result |
| --- | --- |
| Firefox 162, Chrome 159, Edge, each with a passkey in software | make and use work on `http://localhost`; Firefox refuses `127.0.0.1` too |
| A page on another port, in all three | gets a valid signature that names its own address |
| Headers | all three send `Origin` and `Sec-Fetch-Site: same-origin` with our requests |
| `https://localhost` that demands HTTPS for the name | didn't stop our page in any of them |
| A service in WSL, Edge on Windows | works, also with a passkey |
| Bitwarden in Firefox, by the owner | makes a passkey and signs in with it. It typed its user name into the number |
| Bitwarden and the password, by the owner on 2026-12-30 | it did not offer to save it: the name was hidden and read-only. Changed, and tried again the same day: it saves it |
| The link, opened by Windows in the owner's Firefox, on 2026-12-30 | opens with the two words |
| `second-factor add` with Bitwarden's passkey, by the owner on 2026-12-31 | added, and an unlock takes the password with either the passkey or a code |

**Not tried:** whether Bitwarden fills in the password, on our port and on another; Windows Hello and a security key. None of it changes a decision.

## Not in this plan

- Opening, approving, or reading the log on the page: that stays in the terminal
- The page from another machine: SSH and the terminal are the way from afar
- `setup` on the page: once, in the terminal, with the app. A passkey comes after it
- Sealing the file with the passkey as well (PRF): to look at with the vault, in phase 4
- Passkeys safe from quantum computers: open decision 2 in [design](../../design.md)

## Changes while building

- **A sign-in of a later version stops the start of the service,** as a later audit log does. The plan
  wanted a message at the sign-in; now nobody is even shown a service that can't be opened.
- **No passkey while the second factor is off.** There would be no recovery codes, and whoever
  loses the only passkey would be locked out. First `second-factor new`.
- **The page sends the number by itself** after the second digit, and all fields are there from
  the start, or a password manager that looks only once finds none. After the number it says
  what the sign-in is for.
- **Enter alone in the password uses the passkey** when there is one and no code was typed.
- **Over SSH no browser is started,** and in WSL the one of Windows is.
- **A password manager may take the number for the user name.** The field asks four of them to leave
  it alone, and the page throws away what no person typed.
- **The app can't go when no recovery code is left,** or a lost passkey would lock you out.
- **The audit log gets version 3 with the first entry about a passkey,** not at the first start, so that
  whoever has none can go back.
- **Another page that sends the right number once more** is told that a page has the attempt already.
- **After the owner's try, on 2026-12-30:** the name for the password manager can be seen and changed; without
  a passkey the page says how to add one, because the missing button looked like a
  mistake; and at the end a button closes the page.
- **No number any more** (owner, 2026-12-30). It was one more thing to type each time. The terminal opens a link
  with a key that counts once, and page and terminal show the same two words. Better: nobody can end a
  sign-in with a wrong number, and nobody gets in between. Worse: a page that a program
  opened for its own sign-in now works, if you sign in there without having asked for it. The owner
  takes that on: they know when they unlock. What this plan says about the number is how it was.
- **More than an unlock is at stake** on a page for a new password or second factor: the program that began it gets that
  change. Found by the [audit](../../audits/202612/audit-20261230-phase-2.md); so there the page asks for the
  two words and doesn't show them (owner, 2026-12-30). An unlock stays as it was.
- **Tried with the link:** Firefox 162, started as Windows starts it, hands over the key, shows an address without
  it, and lets the page close itself. The opener of Windows does so too, tried by the owner.
- **The browser's answers are not kept as fixtures:** a passkey in software makes them, so each
  comparison can be broken alone, and the browser itself runs in `page.contract.test.ts`.
- **Compared once with `@simplewebauthn/server` 14.2.1** on 20,000 answers, right and changed ones.
  Ours refuses more in two points on purpose: inside another page, and badly formed signatures.
  It had missed one that gives nobody anything: "has a copy" without "may have copies". Added.

## Review notes

- **Round 1, all angles, mine:** `localhost` is two addresses; a fixed port held all the time
  instead of one that is free between sign-ins; password and passkey in one answer, or the page would
  confirm the password alone; a passkey must prove itself before it is kept; a file of a
  later version must not ask to be deleted.
- **Round 2, a reviewer that had not written the plan:** 13 findings, all taken up. The main ones:
  any program could have handed in its own passkey while one is added, now there is a ticket; the
  number was only compared, and a program could ask until it had the same; without the app the
  password alone would have been enough in the terminal; a service in WSL and one on Windows
  can have the same address. It also tried Node's time limits and the ports of WSL.
- **Round 3, over the changes:** a ticket alone would have been enough to add a passkey after a sign-in
  in the terminal, so adding one always signs in on the page; the number counts once.
- **Round 4, over the finished code, by a reviewer who had not written it:** no way in without the
  password and a factor. Nine findings, all taken up: the four changes above about the
  app, the log and the number; "passkey added" stayed in the log when writing it had failed
  and nobody asked; a service from before gave a misleading answer; an attempt didn't end
  while a laptop slept; the reason was wrong when a port can't be had; three tests were missing.
- **Tried to break:** about 380 checks changed one at a time, and what no test noticed got one or is a
  check that another one doubles; about 31,000 random steps with 2,762 sign-ins and 421 new
  passkeys against a simple model.
- **Verdict:** ready; the owner confirmed the five decisions on 2026-12-29. Task 1 may still
  change the second and the fourth.
