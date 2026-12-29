/** What the browser shows. No text from anywhere else is ever put in here. */

const page = (body: string, head = ''): string => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>TaskWarrant</title>
<link rel="stylesheet" href="/page.css">
${head}</head>
<body>
<main>
<h1>TaskWarrant</h1>
${body}
</main>
</body>
</html>
`;

/**
 * All of it is there from the start, or a password manager that looks only once finds
 * nothing to fill in. The user name is for it alone. Bitwarden put it into the number, so
 * that field says, in the words of four of them, that it is none of their business.
 */
export const HTML = page(`<p id="about" class="about">Sign in for a terminal on this computer</p>
<form id="number-form" autocomplete="off">
<label for="number">Number</label>
<input id="number" class="short" inputmode="numeric" pattern="[0-9]{2}" maxlength="2" autocomplete="off" data-bwignore="true" data-1p-ignore="true" data-lpignore="true" data-form-type="other" required autofocus>
<span class="hint">your terminal shows it</span>
</form>
<form id="sign-in">
<input class="away" id="username" name="username" autocomplete="username" value="TaskWarrant" tabindex="-1" aria-hidden="true" readonly>
<label for="password">Password</label>
<input id="password" name="password" type="password" autocomplete="current-password" maxlength="1024" required>
<div id="code-row" class="row">
<label for="code" id="code-label">Code</label>
<input id="code" name="code" class="code" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" maxlength="40">
</div>
<div class="buttons">
<button id="with-code">Sign in</button>
<button id="with-passkey" type="button" hidden>Use a passkey</button>
</div>
</form>
<div id="making" hidden>
<p id="making-text"></p>
<div class="buttons"><button id="make" type="button">Make the passkey</button></div>
</div>
<p id="says" role="status" aria-live="polite"></p>
<noscript><p>This page needs JavaScript. You can also type the password into the terminal: stop there with Ctrl+C and begin again.</p></noscript>`, '<script type="module" src="/page.js"></script>\n');

/** A passkey only works under the one name. */
export const movedHtml = (address: string): string => page(`<p>This page is at <a href="${address}">${address}</a></p>`);

export const STYLE = `:root {
  color-scheme: light dark;
  --back: light-dark(#f4f5f7, #15171a);
  --card: light-dark(#ffffff, #1e2125);
  --line: light-dark(#c9ced6, #444a53);
  --text: light-dark(#1b1f24, #e8eaed);
  --quiet: light-dark(#59616c, #a2a9b3);
  --main: light-dark(#1f5fbf, #7db0ff);
  --on-main: light-dark(#ffffff, #10203a);
  --bad: light-dark(#a4262c, #ff9b9b);
}
* { box-sizing: border-box; }
[hidden] { display: none !important; }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: var(--back); color: var(--text); font: 1rem/1.5 system-ui, sans-serif; }
main { width: min(27rem, 100vw); padding: 2rem; background: var(--card); border: 1px solid var(--line); border-radius: .75rem; }
h1 { margin: 0; font-size: 1.4rem; text-align: center; }
.about { margin: .25rem 0 1.5rem; color: var(--quiet); text-align: center; }
form, .row { display: grid; grid-template-columns: 5.5rem 1fr; gap: .75rem; align-items: center; }
#number-form { grid-template-columns: 5.5rem 4rem 1fr; }
#sign-in { margin-top: .75rem; }
.row, .buttons { grid-column: 1 / -1; }
input { width: 100%; padding: .5rem .65rem; font: inherit; color: inherit; background: var(--back); border: 1px solid var(--line); border-radius: .4rem; }
input:disabled { opacity: .7; }
.short, .code { font-family: ui-monospace, Consolas, monospace; letter-spacing: .12em; }
.hint { color: var(--quiet); font-size: .9rem; }
.away { position: absolute; width: 1px; height: 1px; padding: 0; border: 0; opacity: 0; pointer-events: none; }
.buttons { display: flex; flex-wrap: wrap; gap: .75rem; margin-top: .5rem; }
button { flex: 1; padding: .55rem 1rem; font: inherit; font-weight: 600; color: var(--on-main); background: var(--main); border: 1px solid var(--main); border-radius: .4rem; cursor: pointer; }
button.second { color: var(--main); background: transparent; }
button:disabled { opacity: .6; cursor: default; }
:focus-visible { outline: 3px solid var(--main); outline-offset: 2px; }
#says { margin: 1.25rem 0 0; min-height: 1.5rem; text-align: center; }
#says.bad { color: var(--bad); }
#says:empty { margin-top: 0; min-height: 0; }
`;
