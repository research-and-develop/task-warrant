# Runs on the server as root, in any sh, after people.sh. Nothing here knows TaskWarrant: it gets "apply" or "undo", "with-key" or "never", and who logs in.
do=$1 root=$2 me=$3
set -u
umask 077
export LC_ALL=C PATH="$PATH:/usr/local/bin:/usr/local/sbin:/usr/sbin:/sbin"
# When the other side is gone, this has to go on and put everything back.
trap '' HUP PIPE

OURS=/etc/ssh/sshd_config.d/00-taskwarrant.conf
BEGIN='# BEGIN taskwarrant: put here by secure-logins. Undo it there, or delete these lines and reload sshd'
END='# END taskwarrant'
KEEP=/run/taskwarrant-logins

nothing() { echo "NOTHING CHANGED. $*"; exit 3; }

[ "$(id -u)" = 0 ] || nothing 'This needs root, or a user with sudo that asks for no password.'
command -v sshd >/dev/null && [ -f "$MAIN" ] || nothing 'There is no OpenSSH server that this script knows.'
. /etc/os-release 2>/dev/null
case "${ID:-}" in
  ubuntu | debian | alpine | fedora | rocky | almalinux) ;;
  *) nothing "This system (${ID:-unknown}) was never tried with this script." ;;
esac
# sshd itself makes this one only when it starts.
mkdir -p -m 755 /run/sshd "$KEEP"
exec 7>"$KEEP/lock"
# What is started from here must not hold it any longer than we do: "7>&-".
flock -n 7 || nothing 'Another change of the logins is going on.'

# Everything below trusts what it has written there.
{ echo "$BEGIN" > "$KEEP/said"; } 2>/dev/null && [ -s "$KEEP/said" ] || nothing "Nothing can be written to $KEEP. Is /run full? Look with: df -h /run"
sshd -T >/dev/null 2>"$KEEP/said" || nothing "sshd says that its settings are wrong already: $(head -n 2 "$KEEP/said")"

# --- Who else gets in with a key, and could repair the server? ---

OUR_KEYS=$(our_keys)
others() {
  for who in $(people); do
    [ "$who" = root ] && [ "$1" = never ] && continue
    is_allowed "$who" anywhere && gets_shell "$who" && is_admin "$who" || continue
    keys_of "$who" | while read -r kind key comment; do echo "$who ${comment:-$kind}"; done
  done
}

without_key() {
  for who in $(with_password); do
    has_password "$who" && is_allowed "$who" && [ -z "$(keys_of "$who")" ] && printf '%s ' "$who"
  done
}

# --- The change ---

settings() {
  echo 'PasswordAuthentication no'
  echo 'KbdInteractiveAuthentication no'
  # The name of before, for an sshd that still shows it.
  sshd -T 2>/dev/null | grep -q '^challengeresponseauthentication' && echo 'ChallengeResponseAuthentication no'
  echo "PermitRootLogin $1"
}

# The first value counts for sshd, so ours have to come before all others: in a file of our own if the others are read first thing, or at the top.
takes_files() { awk 'NF && $1 !~ /^#/ { ok = (tolower($1) == "include" && $2 ~ /sshd_config\.d\/\*\.conf$/); exit } END { exit !ok }' "$MAIN"; }
# Without both lines, each once and in this order, nobody can say where ours end, and the rest of the file would go with them.
marks_are_right() { awk -v from="$BEGIN" -v to="$END" '/^#.*(BEGIN|END) taskwarrant/ { marks = marks ($0 == from ? "b" : $0 == to ? "e" : "?") } END { exit !(marks == "" || marks == "be") }' "$MAIN"; }
main_without_ours() { awk -v from="$BEGIN" -v to="$END" '$0 == from { skip = 1 } !skip { print } $0 == to { skip = 0 }' "$MAIN"; }

same() { [ "$(cksum < "$1")" = "$(cksum < "$2")" ]; }
# What a command says, in a file. On a full disk only a piece of it would be there, and that fails.
whole() { file=$1; shift; "$@" > "$file" 2>/dev/null; [ "$("$@" | cksum)" = "$(cksum < "$file")" ]; }
# A file from another one. Under another name first, so that no half file is ever read.
put() { cp -p "$MAIN" "$1.new" && cat "$2" > "$1.new" && same "$2" "$1.new" && mv "$1.new" "$1" || { rm -f "$1.new"; return 1; }; }

# Before anything changes. Without a whole copy there would be no way back.
remember() {
  rm -f "$KEEP/ours"
  cp -p "$MAIN" "$KEEP/main" 2>/dev/null && same "$MAIN" "$KEEP/main" || nothing "No copy of $MAIN could be made in $KEEP. Is /run full?"
  [ ! -f "$OURS" ] || { cp -p "$OURS" "$KEEP/ours" 2>/dev/null && same "$OURS" "$KEEP/ours"; } || nothing "No copy of $OURS could be made in $KEEP. Is /run full?"
}

reload() {
  if [ -d /run/systemd/system ]; then
    for unit in ssh.service sshd.service; do
      systemctl is-active -q "$unit" && { systemctl reload "$unit"; return; }
    done
    # Then a new sshd starts for each login, and reads its settings then.
    systemctl is-active -q ssh.socket || systemctl is-active -q sshd.socket
  elif command -v rc-service >/dev/null && rc-service -q sshd status >/dev/null 2>&1; then
    rc-service -q sshd reload
  else
    kill -HUP "$(cat "$(sshd -T 2>/dev/null | awk '$1 == "pidfile" { print $2 }')")"
  fi
}

go_back() {
  trap '' TERM INT
  back=yes
  if [ -f "$KEEP/ours" ]; then put "$OURS" "$KEEP/ours" || back=; else rm -f "$OURS" || back=; fi
  same "$KEEP/main" "$MAIN" || put "$MAIN" "$KEEP/main" || back=
  if [ -z "$back" ]; then echo "NOT TAKEN BACK: $1. And the files of before could not be put back, perhaps because the disk is full. They are in $KEEP, so LOOK AT THIS SERVER NOW."
  elif reload 7>&-; then echo "TAKEN BACK: $1. Everything is as it was before."
  else echo "TAKEN BACK: $1. But sshd could not be reloaded, so LOOK AT THIS SERVER NOW."; fi
  exit 4
}

# Shows whom the new settings don't reach.
not_reached() {
  for who in $({ echo root; people; with_password; } | sort -u); do
    [ "$(value "$who" passwordauthentication) $(value "$who" kbdinteractiveauthentication)" = 'no no' ] || printf '%s ' "$who"
  done
  # It shows "prohibit-password" under its old name.
  [ "$(value root permitrootlogin | sed 's/^without-password$/prohibit-password/')" = "$mode" ] || echo 'root (PermitRootLogin)'
}

prove() {
  sshd -t 2>"$KEEP/said" || go_back "sshd doesn't accept it: $(head -n 2 "$KEEP/said")"
  if [ "$do" = apply ]; then
    left=$(not_reached)
    [ -z "$left" ] || go_back "it has no effect for ${left% }, because of another setting"
  fi
  reload 7>&- || go_back 'sshd could not be reloaded'
  echo 'PROVE IT'
  answer=$(timeout 60 head -n 1 7>&-)
  [ "$answer" = keep ] || go_back 'nobody could log in again'
}

# A reload also brings what somebody else changed and never loaded, and that would stay when ours is taken back.
key_files "$me" | while read -r file; do grep ' taskwarrant$' "$file"; done | grep -q . && is_allowed "$me" && [ "$(value "$me" pubkeyauthentication)" = yes ] ||
  nothing 'The settings of sshd on this server would shut TaskWarrant out as soon as they are loaded. Somebody changed them and did not load them yet, so look at /etc/ssh first.'

marks_are_right || nothing "Somebody changed the lines that stand around the settings of this script in $MAIN (BEGIN taskwarrant, END taskwarrant). Take them and what belongs to them out by hand, then run this again."

if [ "$do" = undo ]; then
  if [ ! -f "$OURS" ] && ! grep -qxF "$BEGIN" "$MAIN"; then echo 'There is nothing to undo.'; exit 0; fi
  remember
  whole "$KEEP/new" main_without_ours || nothing "$KEEP/new could not be written. Is /run full?"
  trap 'go_back "it was stopped"' TERM INT
  rm -f "$OURS" || go_back 'its file could not be removed'
  same "$KEEP/new" "$MAIN" || put "$MAIN" "$KEEP/new" || go_back 'the settings could not be written'
  prove
  echo "UNDONE. Passwords are $( [ "$(value "$me" passwordauthentication)" = yes ] && echo 'allowed again' || echo 'still not allowed, because of another setting' ). Root: $(value root permitrootlogin)."
  exit 0
fi

now=$(value root permitrootlogin)
case "$root $now" in
  never*) mode=no ;;
  # Never more than before.
  *' no' | *' forced-commands-only') mode=$now ;;
  *) mode=prohibit-password ;;
esac
[ "$mode" != no ] || [ "$(id -u "$me")" != 0 ] || nothing 'TaskWarrant itself logs in as root here, so root has to be allowed: use "with-key", or add the server with another user.'
[ "$(value "$me" authenticationmethods)" = any ] || nothing "This server asks for several proofs at a login (AuthenticationMethods $(value "$me" authenticationmethods)). Somebody set that up with care, so look at it yourself."
found=$(more_allowed; less_allowed)
[ -z "$found" ] || nothing "These lines hold only for certain people or places. They would win over this change, or somebody could be shut out there without a password:
$found"
# "forced-commands-only" gives root no shell, whatever key there is.
case "$mode" in no | forced-commands-only) root=never ;; esac
has=$(others "$root")
[ -n "$has" ] || nothing 'Nobody but TaskWarrant would get in any more: there is no other key of a user that can administer this server. It counts when sshd takes it from everywhere, and gives a shell to root or to somebody with all rights of sudo. Put your own there first, from your computer, and try that it works:
   ssh-copy-id <your user>@<this server>'

# The whole new file.
with_ours() {
  if takes_files; then echo '# Put here by secure-logins of TaskWarrant. Undo it there, or delete this file and reload sshd.'; settings "$mode"
  else echo "$BEGIN"; settings "$mode"; echo "$END"; main_without_ours; fi
}
remember
whole "$KEEP/new" with_ours || nothing "$KEEP/new could not be written. Is /run full?"
if takes_files; then target=$OURS; else target=$MAIN; fi
trap 'go_back "it was stopped"' TERM INT
put "$target" "$KEEP/new" || go_back 'the settings could not be written'
prove
trap '' TERM INT

echo "DONE. This server takes no password over SSH any more. Root: $([ "$mode" = no ] && echo 'never' || echo "only with a key ($mode)")."
echo 'These get in, besides TaskWarrant:'
echo "$has" | sed 's/^/   /'
left=$(without_key)
[ -z "$left" ] || echo "WITHOUT A WAY IN now, because they have a password and no key: ${left% }"
