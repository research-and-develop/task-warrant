# Who can log in to this server over SSH, and how. Only reads. Needs root and the OpenSSH server.

# What counts for somebody, as sshd itself sees it.
counts() { sshd -T -C "user=$1,host=example,addr=203.0.113.9" 2>/dev/null; }
value() { counts "$1" | awk -v key="$2" '$1 == key { $1 = ""; print substr($0, 2); exit }'; }

# A field of somebody in /etc/shadow. The second one is the password: nothing, a hash, or a sign that there is none.
shadow() { awk -F: -v who="$1" -v at="$2" '$1 == who { print $at }' /etc/shadow; }
kept() { shadow "$1" 2; }
has_password() { case "$(kept "$1")" in '' | '!'* | '*'*) return 1 ;; esac; }

people() { getent passwd | awk -F: '$7 !~ /(nologin|false|sync|shutdown|halt)$/ { print $1 }'; }
# Whoever a password could let in, or nothing at all. Without a shell too: files and tunnels need none.
with_password() { awk -F: '$2 !~ /^[!*]/ { print $1 }' /etc/shadow; }

today() { echo $(($(date +%s) / 86400)); }
is_expired() { shadow "$1" 8 | awk -v today="$(today)" '$1 != "" && $1 >= 0 && $1 <= today { is = 1 } END { exit !is }'; }
# Then a login with a key ends at the question for the old password, which not everybody has.
must_change() { [ "$(shadow "$1" 3)" = 0 ] || [ "$(awk -F: -v who="$1" -v today="$(today)" '$1 == who && $3 != "" && $5 != "" && $5 >= 0 && $3 + $5 < today { print "yes" }' /etc/shadow)" = yes ]; }

# Each says "free" for all rights without a password, and "password" for all rights with one. One command alone repairs nothing.
# For both programs the last rule that fits decides.
sudo_rights() {
  command -v sudo >/dev/null || return 0
  sudo -n -l -U "$1" 2>/dev/null | awk '
    /(rootpw|targetpw|runaspw)/ { another = 1 }
    /may run the following/ { inside = 1; next }
    inside && /!/ { less = 1 }
    inside && /^ *\((ALL|root)( : [^)]*)?\) ([A-Z_]+: )*ALL$/ { last = /NOPASSWD: / ? "free" : another ? "" : "password" }
    END { if (!less) print last }'
}
doas_rights() {
  command -v doas >/dev/null || return 0
  [ -f /etc/doas.conf ] || return 0
  # Only the one of Alpine reads the folder too.
  { cat /etc/doas.conf; echo; [ ! -f /etc/alpine-release ] || for file in /etc/doas.d/*.conf; do [ -f "$file" ] && { cat "$file"; echo; }; done; } | awk -v who="$1" -v groups=" $(id -Gn "$1") " '
    { sub(/#.*/, ""); gsub(/\{[^}]*\}/, "") }
    $1 != "permit" && $1 != "deny" { next }
    {
      free = 0
      for (i = 2; $i ~ /^(nopass|nolog|persist|keepenv|setenv)$/; i++) if ($i == "nopass") free = 1
      if ($i != who && !(substr($i, 1, 1) == ":" && index(groups, " " substr($i, 2) " "))) next
      if ($1 == "deny") { last = ""; next }
      if ($(i + 1) == "as" && $(i + 2) == "root") i += 2
      if (i == NF) last = free ? "free" : "password"
    }
    END { print last }'
}

# Who could repair the server, once they are in.
is_admin() {
  must_change "$1" && return 1
  [ "$(id -u "$1")" = 0 ] && return 0
  case " $(sudo_rights "$1") $(doas_rights "$1") " in
    *free*) return 0 ;;
    *password*) has_password "$1" ;;
    *) return 1 ;;
  esac
}

# A key gives them a shell, and not only one command or a part of the disk.
gets_shell() {
  [ "$(value "$1" pubkeyauthentication) $(value "$1" forcecommand) $(value "$1" chrootdirectory)" = 'yes none none' ] || return 1
  shell=$(getent passwd "$1" | cut -d: -f7)
  [ -x "${shell:-/bin/sh}" ]
}

in_list() {
  # $1: names, $2: patterns as sshd writes them
  for one in $1; do for pattern in $2; do
    # shellcheck disable=SC2254
    case "$one" in ${pattern%%@*}) return 0 ;; esac
  done; done
  return 1
}

# $2: "anywhere", when somebody who is only allowed from certain places doesn't count.
is_allowed() {
  allow=$(counts "$1" | awk '$1 == "allowusers" { print $2 }') deny=$(counts "$1" | awk '$1 == "denyusers" { print $2 }')
  groups=$(counts "$1" | awk '$1 == "allowgroups" { print $2 }') no_groups=$(counts "$1" | awk '$1 == "denygroups" { print $2 }')
  set -f
  ok=0
  if [ -n "$allow" ]; then
    [ "${2:-}" != anywhere ] || allow=$(printf '%s\n' "$allow" | grep -v '@[^*]')
    in_list "$1" "$allow" || ok=1
  fi
  [ -n "$deny" ] && in_list "$1" "$deny" && ok=1
  [ -n "$groups" ] && ! in_list "$(id -Gn "$1")" "$groups" && ok=1
  [ -n "$no_groups" ] && in_list "$(id -Gn "$1")" "$no_groups" && ok=1
  # Without PAM, sshd lets nobody in whose account is locked.
  [ "$(value "$1" usepam)" = yes ] || case "$(kept "$1")" in '!'*) ok=1 ;; esac
  set +f
  is_expired "$1" && ok=1
  return $ok
}

# Where somebody's keys are, as far as sshd would read them.
key_files() {
  home=$(getent passwd "$1" | cut -d: -f6)
  for file in $(value "$1" authorizedkeysfile); do
    file=$(printf '%s' "$file" | sed "s|%h|$home|g; s|%u|$1|g; s|%%|%|g")
    case "$file" in /*) ;; *) file="$home/$file" ;; esac
    [ -f "$file" ] && is_safe "$file" "$1" "$home" && echo "$file"
  done
}

# sshd takes no keys from a place that others could write to.
is_safe() {
  place=$1
  while [ "$place" != / ]; do
    case "$(stat -c '%U %A' "$place" 2>/dev/null)" in "$2 "?????-??-* | "root "?????-??-*) ;; *) return 1 ;; esac
    [ "$place" = "$3" ] && return 0
    place=$(dirname "$place")
  done
}

# The keys of TaskWarrant, wherever somebody has put them. Set OUR_KEYS to this before "keys_of".
our_keys() { for who in $(people); do key_files "$who"; done | while read -r file; do awk '/ taskwarrant$/ { print $(NF - 1) }' "$file"; done | sort -u | tr '\n' ' '; }

# The keys of somebody that are not ours and that sshd takes, each as "<kind> <key> <comment>". A key with conditions in front may
# not open a shell, so it doesn't count.
keys_of() {
  takes=",$(value "$1" pubkeyacceptedalgorithms)," least=$(value "$1" requiredrsasize)
  key_files "$1" | while read -r file; do grep -E '^(ssh-rsa|ssh-ed25519|ecdsa-|sk-)' "$file"; done | while read -r kind key comment; do
    case " $OUR_KEYS " in *" $key "*) continue ;; esac
    # RSA signs under newer names than that of the key.
    name=$kind; [ "$kind" != ssh-rsa ] || name=rsa-sha2-512
    case "$takes" in *",$name,"*) ;; *) continue ;; esac
    # A line that was broken when it was pasted is no key.
    size=$(printf '%s %s\n' "$kind" "$key" | ssh-keygen -lf - 2>/dev/null | cut -d' ' -f1)
    [ -n "$size" ] && { [ "$kind" != ssh-rsa ] || [ "$size" -ge "${least:-1024}" ]; } && echo "$kind $key $comment"
  done
}

# --- The settings of sshd, as they are written ---

MAIN=/etc/ssh/sshd_config

# All of them in the order in which sshd reads them, each as "<for whom>|<file>, line <n>|<the line>". For whom: "all", or as it
# stands in a "Match": "people" for users and groups, which "counts" can ask for, and "places" for all else, which it can't.
written() {
  # $1: file, $2: for whom it is read, $3: how deep. sshd itself stops at 16.
  [ "$3" -le 16 ] || return 0
  awk -v file="$1" -v outside="$2" '
    BEGIN { whom = outside }
    {
      gsub(/["\r]/, ""); sub(/^[ \t]+/, "")
      if (match($0, /^[A-Za-z]+[ \t]*=/)) $0 = substr($0, 1, RLENGTH - 1) " " substr($0, RLENGTH + 1)
      key = tolower($1)
    }
    key == "" || /^#/ { next }
    key == "match" {
      gsub(/=/, " ")
      if (tolower($2) == "all") { whom = outside; next }
      whom = outside == "places" ? "places" : "people"
      for (i = 2; i <= NF; i += 2) if (tolower($i) !~ /^(user|group)$/) whom = "places"
      next
    }
    key == "include" { for (i = 2; i <= NF; i++) print "include|" whom "|" $i; next }
    { print whom "|" file ", line " FNR "|" $0 }
  ' "$1" | while IFS='|' read -r whom where line; do
    if [ "$whom" != include ]; then printf '%s|%s|%s\n' "$whom" "$where" "$line"; continue; fi
    case "$line" in /*) ;; *) line="/etc/ssh/$line" ;; esac
    for inner in $line; do [ -f "$inner" ] && written "$inner" "$where" $(($3 + 1)); done
  done
}

# What a "Match" allows more than the rest. It wins over whatever stands outside.
more_allowed() {
  written "$MAIN" all 0 | awk -F'|' '
    { split($3, word, /[ \t]+/); key = tolower(word[1]); is = tolower(word[2]) }
    $1 != "all" && is == "yes" && key ~ /^(passwordauthentication|kbdinteractiveauthentication|challengeresponseauthentication|permitrootlogin|permitemptypasswords)$/ { print $2 ": " $3 }'
}

# What could shut somebody out at a certain place, or asks for more than a key. Nobody can say from here whom it hits.
less_allowed() {
  written "$MAIN" all 0 | awk -F'|' '
    { split($3, word, /[ \t]+/); key = tolower(word[1]); is = tolower(word[2]) }
    $1 != "all" && key == "authenticationmethods" && is != "any" { print $2 ": " $3 }
    $1 == "places" && (key ~ /^(allowusers|denyusers|allowgroups|denygroups|forcecommand|chrootdirectory|authorizedkeysfile|refuseconnection)$/ || key == "pubkeyauthentication" && is == "no" || key == "permitrootlogin" && is != "yes") { print $2 ": " $3 }'
}
