# Whether this server installs updates by itself. Only reads. Settings alone do nothing: what starts them has to run too.

# A timer counts when it starts with the system and waits now.
timers_run() { for one in "$@"; do systemctl is-enabled -q "$one" 2>/dev/null && systemctl is-active -q "$one" || return 1; done; }

APT_TIMERS='apt-daily.timer apt-daily-upgrade.timer'
apt_is_on() {
  case "$(apt-config dump APT::Periodic::Unattended-Upgrade | sed 's/.*"\(.*\)".*/\1/')" in '' | 0) return 1 ;; esac
  command -v unattended-upgrade >/dev/null || return 1
  # shellcheck disable=SC2086
  [ ! -d /run/systemd/system ] || timers_run $APT_TIMERS
}

DNF=/etc/dnf/automatic.conf
# Another name on each, in the order in which they came. Those with "install" do so whatever the settings say.
dnf_timers() { for one in dnf5-automatic.timer dnf-automatic.timer dnf-automatic-install.timer; do systemctl cat "$one" >/dev/null 2>&1 && echo "$one"; done; }
dnf_is_on() {
  for timer in $(dnf_timers); do
    timers_run "$timer" || continue
    [ "$timer" = dnf-automatic-install.timer ] || grep -qE '^ *apply_updates *= *(yes|true|1)' "$DNF" 2>/dev/null && return 0
  done
  return 1
}

crond_runs() { rc-service -q crond status >/dev/null 2>&1; }
apk_is_on() {
  crond_runs || return 1
  grep -qsE '^[^#]*apk.* upgrade' /etc/crontabs/root && return 0
  # "run-parts" takes only what can be run and has no dot in its name.
  for job in /etc/periodic/*/*; do
    case "${job##*/}" in *.*) continue ;; esac
    [ -x "$job" ] && grep -qsE '^[^#]*apk.* upgrade' "$job" && return 0
  done
  return 1
}
