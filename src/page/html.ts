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
 * nothing to fill in. The name is for it alone, and nobody checks it: Bitwarden offers to
 * save a password only with one that can be seen and changed.
 */
export const HTML = page(`<p id="about" class="about">Sign in for a terminal on this computer</p>
<div id="compare" class="compare" hidden>
<p id="words" class="words"></p>
<p class="hint">Not the words in your terminal? Close this page.</p>
</div>
<p id="danger" class="compare danger" hidden>Your terminal shows no words? Close this page: a program wants to change how you sign in.</p>
<form id="sign-in">
<div id="typed-row" class="row" hidden>
<label for="typed">Words</label>
<input id="typed" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="40" placeholder="the two words in your terminal" data-bwignore="true" data-1p-ignore="true" data-lpignore="true" data-form-type="other">
</div>
<label for="username">Name</label>
<input id="username" name="username" autocomplete="username" value="TaskWarrant" maxlength="100" spellcheck="false" title="Only for your password manager">
<label for="password">Password</label>
<input id="password" name="password" type="password" autocomplete="current-password" maxlength="1024">
<div id="code-row" class="row">
<label for="code" id="code-label">Code</label>
<input id="code" name="code" class="code" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" maxlength="40">
</div>
<div class="buttons">
<button id="with-code">Sign in</button>
<button id="with-passkey" type="button" hidden>Use a passkey</button>
</div>
<p id="no-passkey" class="row hint" hidden>You have no passkey yet. To add one, type in a terminal: twarrant second-factor add &lt;name&gt;</p>
</form>
<div id="making" hidden>
<p id="making-text"></p>
<div class="buttons"><button id="make" type="button">Make the passkey</button></div>
</div>
<p id="says" role="status" aria-live="polite"></p>
<div id="finished" class="buttons" hidden><button id="close" type="button">Close this page</button></div>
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
.compare { margin: 0 0 1.5rem; padding: .75rem; text-align: center; border: 1px solid var(--line); border-radius: .4rem; }
.compare p { margin: 0; }
.danger { color: var(--bad); font-size: .9rem; }
.words { font-size: 1.3rem; font-weight: 600; }
.row, .buttons { grid-column: 1 / -1; }
input { width: 100%; padding: .5rem .65rem; font: inherit; color: inherit; background: var(--back); border: 1px solid var(--line); border-radius: .4rem; }
.code { font-family: ui-monospace, Consolas, monospace; letter-spacing: .12em; }
.row.hint { display: block; margin: .25rem 0 0; }
.hint { color: var(--quiet); font-size: .9rem; }
.buttons { display: flex; flex-wrap: wrap; gap: .75rem; margin-top: .5rem; }
button { flex: 1; padding: .55rem 1rem; font: inherit; font-weight: 600; color: var(--on-main); background: var(--main); border: 1px solid var(--main); border-radius: .4rem; cursor: pointer; }
button.second { color: var(--main); background: transparent; }
button:disabled { opacity: .6; cursor: default; }
:focus-visible { outline: 3px solid var(--main); outline-offset: 2px; }
#says { margin: 1.25rem 0 0; min-height: 1.5rem; text-align: center; }
#says.bad { color: var(--bad); }
#finished { margin-top: 1.25rem; }
#says:empty { margin-top: 0; min-height: 0; }
`;
