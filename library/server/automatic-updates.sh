# Runs on the server as root, in any sh, after updates.sh.
do=$1
set -u
umask 022
export LC_ALL=C DEBIAN_FRONTEND=noninteractive PATH="$PATH:/usr/local/bin:/usr/local/sbin:/usr/sbin:/sbin"
# An installation that is cut off in the middle is worse than one that goes on for a minute.
trap '' HUP PIPE

MARK='# Put here by automatic-updates of TaskWarrant'
KEEP=/var/lib/taskwarrant
SAID=$(mktemp) || exit 1
trap 'rm -f "$SAID"' EXIT

nothing() { echo "NOTHING CHANGED. $*"; exit 3; }
failed() { echo "FAILED: $*"; tail -n 5 "$SAID"; exit 4; }
have() { command -v "$1" >/dev/null 2>&1; }
# Under another name first, so that no half file is ever read.
put() { cat > "$1.taskwarrant-new" && chmod "$2" "$1.taskwarrant-new" && mv "$1.taskwarrant-new" "$1"; }
ours() { [ -f "$1" ] && grep -qF "$MARK" "$1"; }
# Notes for "undo": what was there before.
note() { mkdir -p "$KEEP" && : > "$KEEP/updates-$1"; }
noted() { [ -f "$KEEP/updates-$1" ]; }
has_notes() { ls "$KEEP"/updates-* >/dev/null 2>&1; }
forget() { rm -f "$KEEP"/updates-*; rmdir "$KEEP" 2>/dev/null; return 0; }
# Takes everything of this script back after a failure, and says why.
take_back() {
  why=$(tail -n 5 "$SAID")
  "${kind}_undo"
  forget
  echo "FAILED: $1. All that this script had set is gone again."
  printf '%s\n' "$why"
  exit 4
}
already() { echo 'Somebody has switched on updates by themselves already, so NOTHING CHANGED.'; exit 0; }
none() { echo 'There is nothing to undo.'; exit 0; }

[ "$(id -u)" = 0 ] || nothing 'This needs root, or a user with sudo that asks for no password.'
systemd=; [ ! -d /run/systemd/system ] || systemd=yes
. /etc/os-release 2>/dev/null

# --- Timers of systemd ---

# Somebody who masks a timer never wants it to run.
not_masked() {
  for one in "$@"; do
    [ "$(systemctl is-enabled "$one" 2>/dev/null)" != masked ] || nothing "Somebody has forbidden $one on this server. If that is no longer wanted: systemctl unmask $one"
  done
}
# Notes how each was, unless an earlier run has done so.
switch_on() {
  for one in "$@"; do
    systemctl is-enabled -q "$one" 2>/dev/null || note "disabled-$one"
    systemctl is-active -q "$one" || note "stopped-$one"
  done
  systemctl enable --now -q "$@" 2>"$SAID"
}
switch_back() {
  for file in "$KEEP"/updates-disabled-*; do [ ! -f "$file" ] || systemctl disable -q "${file##*/updates-disabled-}" 2>/dev/null; done
  for file in "$KEEP"/updates-stopped-*; do [ ! -f "$file" ] || systemctl stop -q "${file##*/updates-stopped-}" 2>/dev/null; done
  return 0
}

# --- Ubuntu, Debian ---

APT=/etc/apt/apt.conf.d/99taskwarrant-updates
apt_settings() {
  echo "// $MARK"
  cat <<'END'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
Unattended-Upgrade::Automatic-Reboot "false";
#clear Unattended-Upgrade::Allowed-Origins;
#clear Unattended-Upgrade::Origins-Pattern;
Unattended-Upgrade::Origins-Pattern {
  "origin=Ubuntu,archive=${distro_codename}-security,label=Ubuntu";
  "origin=UbuntuESMApps,archive=${distro_codename}-apps-security";
  "origin=UbuntuESM,archive=${distro_codename}-infra-security";
  "origin=Debian,codename=${distro_codename}-security,label=Debian-Security";
};
END
}

apt_apply() {
  ours "$APT" || { apt_is_on && already; }
  # shellcheck disable=SC2086
  [ -z "$systemd" ] || not_masked $APT_TIMERS
  if ! have unattended-upgrade; then
    note installed
    { apt-get -o DPkg::Lock::Timeout=120 update && apt-get -o DPkg::Lock::Timeout=120 install -y --no-install-recommends unattended-upgrades; } >"$SAID" 2>&1 </dev/null || failed 'unattended-upgrades could not be installed'
  fi
  apt_settings | put "$APT" 644
  # It reads all settings, and says what it would do.
  if ! apt-config dump >"$SAID" 2>&1 || ! timeout 300 unattended-upgrade --dry-run >"$SAID" 2>&1 </dev/null; then take_back 'the settings do not work'; fi
  # shellcheck disable=SC2086
  [ -z "$systemd" ] || switch_on $APT_TIMERS || take_back 'the timers of apt could not be switched on'
}

apt_undo() {
  ours "$APT" || has_notes || none
  rm -f "$APT"
  [ -z "$systemd" ] || switch_back
  if noted installed; then apt-get -o DPkg::Lock::Timeout=120 purge -y unattended-upgrades >"$SAID" 2>&1 </dev/null || failed 'unattended-upgrades could not be removed'; fi
}

# --- Fedora, Rocky, Alma, Red Hat ---

dnf_apply() {
  [ -n "$systemd" ] || nothing 'This system has no systemd, which starts the updates.'
  ours "$DNF" || { dnf_is_on && already; }
  # shellcheck disable=SC2046
  not_masked $(dnf_timers | head -n 1)
  if [ -z "$(dnf_timers)" ]; then
    note installed
    { dnf install -y dnf5-plugin-automatic || dnf install -y dnf-automatic; } >"$SAID" 2>&1 </dev/null || failed 'dnf-automatic could not be installed'
  fi
  if [ -f "$DNF" ] && ! ours "$DNF"; then mkdir -p "$KEEP" && cp -p "$DNF" "$KEEP/updates-automatic.conf"; fi
  put "$DNF" 644 <<END
$MARK
[commands]
upgrade_type = security
download_updates = yes
apply_updates = yes
reboot = never
random_sleep = 0
[emitters]
emit_via = stdio
END
  timer=$(dnf_timers | head -n 1)
  [ -n "$timer" ] && switch_on "$timer" || take_back 'the timer could not be switched on'
}

dnf_undo() {
  ours "$DNF" || has_notes || none
  switch_back
  if [ -f "$KEEP/updates-automatic.conf" ]; then cp -p "$KEEP/updates-automatic.conf" "$DNF.taskwarrant-new" && mv "$DNF.taskwarrant-new" "$DNF"; elif ours "$DNF"; then rm -f "$DNF"; fi
  if noted installed; then
    for one in dnf5-plugin-automatic dnf-automatic; do rpm -q "$one" >/dev/null 2>&1 && { dnf remove -y "$one" >"$SAID" 2>&1 </dev/null || failed "$one could not be removed"; }; done
  fi
}

# --- Alpine ---

# Its name has no dot, or it would never be run.
APK=/etc/periodic/daily/taskwarrant-updates
apk_apply() {
  ours "$APK" || { apk_is_on && already; }
  grep -vE '^[ \t]*(#|$)' /etc/apk/repositories | grep -qE '/(edge|latest-stable)/' && nothing 'Its packages come from "edge" or "latest-stable", so an update could bring the next version of the system. Name one version in /etc/apk/repositories first.'
  apk update >"$SAID" 2>&1 </dev/null || failed 'the list of updates could not be read'
  put "$APK" 755 <<END
#!/bin/sh
$MARK
apk update -q && apk upgrade -q 2>&1 | logger -t updates
END
  # It may be running without starting with the system, or the other way round.
  rc-update show 2>/dev/null | grep -qE '^ *crond \| *[a-z]' || { note crond-added; rc-update add crond default >"$SAID" 2>&1 || take_back 'crond, which starts the updates, could not be switched on'; }
  crond_runs || { note crond-started; rc-service crond start >"$SAID" 2>&1 || take_back 'crond, which starts the updates, could not be started'; }
}
apk_undo() {
  ours "$APK" || has_notes || none
  rm -f "$APK"
  { noted crond-started && rc-service crond stop; noted crond-added && rc-update del crond default; } >"$SAID" 2>&1
  return 0
}

case "${ID:-}" in
  ubuntu | debian) kind=apt ;;
  fedora | rocky | almalinux) kind=dnf ;;
  alpine) kind=apk ;;
  *) nothing "This system (${ID:-unknown}) was never tried with this script." ;;
esac
# So that two never run at once. Nothing that is started may hold it longer than we do.
exec 7>/run/taskwarrant-updates.lock
flock -n 7 || nothing 'Another change of the updates is going on.'

if [ "$do" = undo ]; then
  "${kind}_undo" 7>&-
  forget
  echo 'UNDONE. Updates are not installed by themselves any more.'
else
  "${kind}_apply" 7>&-
  echo "DONE. This server installs $([ $kind = apk ] && echo 'all updates of its version' || echo 'its security updates') by itself once a day, and never restarts itself. The ones that wait now come with the next turn."
fi
