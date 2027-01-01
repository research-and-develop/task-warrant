# Runs on the server, in any sh, after people.sh, ports.sh and updates.sh, and only reads. `show`: all, or only the
# problems and what was not seen, each in one line, so that the same of many servers can be put together.
export LC_ALL=C PATH="$PATH:/usr/local/bin:/usr/local/sbin:/usr/sbin:/sbin"

have() { command -v "$1" >/dev/null 2>&1; }
ask() { timeout "$1" sh -c "$2" 2>/dev/null </dev/null; }
row() { tr '\n' ' ' | sed 's/ *$//'; }
all() { [ "$show" = all ]; }
found=
good() { ! all || echo "OK        $1"; }
bad() { found=yes; echo "PROBLEM   $1"; ! all || [ -z "${2:-}" ] || echo "          -> $2"; }
dark() { found=yes; echo "NOT SEEN  $1"; }
more() { ! all || echo "          $1"; }
part() { ! all || { echo; echo "== $1"; }; }
root=; [ "$(id -u)" != 0 ] || root=yes
systemd=; [ ! -d /run/systemd/system ] || systemd=yes
. /etc/os-release 2>/dev/null
today=$(date +%Y-%m-%d)

! all || echo "${PRETTY_NAME:-unknown system}, ${today}$([ -n "$root" ] || echo '. Without sudo, so much is NOT SEEN')"

part LOGINS
sshd=; [ -n "$root" ] && have sshd && sshd -T >/dev/null 2>&1 && sshd=yes
if [ -z "$sshd" ]; then dark 'who can log in over SSH: this needs root and OpenSSH'; else
  with_password= with_key= OUR_KEYS=$(our_keys)
  for who in $({ people; with_password; } | sort -u); do
    is_allowed "$who" || continue
    rooted=; [ "$who" = root ] && rooted=$(value root permitrootlogin)
    [ "$rooted" = no ] && continue
    [ -z "$rooted" ] || [ "$rooted" = yes ] || rooted=key
    [ "$rooted" != key ] && [ "$(value "$who" passwordauthentication) $(value "$who" kbdinteractiveauthentication)" != 'no no' ] && case "$(kept "$who")" in '!'* | '*'*) ;; '') [ "$(value "$who" permitemptypasswords)" = yes ] && with_password="$with_password $who(WITHOUT ANY)" ;; *) with_password="$with_password $who" ;; esac
    number=$(keys_of "$who" | wc -l)
    [ "$number" -eq 0 ] || with_key="$with_key
          $who: $(keys_of "$who" | awk '{ print ($3 == "" ? "a key without a name" : $3) }' | head -n 10 | row)"
  done
  tries=$(if [ -n "$systemd" ]; then ask 30 'journalctl -q -o cat --since "-7 days" -t sshd -t sshd-session -t sshd-auth'; else ask 30 'cat /var/log/auth.log /var/log/messages'; fi | grep -cE 'Failed password|Invalid user')
  default=$(sshd -T 2>/dev/null | awk '$1 == "passwordauthentication" { print $2 }')
  more=$(more_allowed)
  if [ -n "$with_password" ]; then bad "These can log in with a password:$with_password. Wrong attempts in the log of the last days: $tries" 'the script secure-logins ends that, once everybody who needs to get in has a key'
  elif [ "$default" = yes ]; then bad "Passwords are allowed over SSH, though nobody has one now. Wrong attempts in the log of the last days: $tries" 'the script secure-logins ends that'
  elif [ -z "$more" ]; then good 'Nobody can log in over SSH with a password'; fi
  [ -z "$more" ] || bad "Certain people or places are allowed more than the rest: $(printf '%s\n' "$more" | head -n 10 | tr '\n' ';' | sed 's/;$//; s/;/; /g')" 'take these lines out if nobody needs them. The script secure-logins changes nothing as long as they are there'
  case "$(value root permitrootlogin)" in
    yes) bad 'Root may log in with a password' 'the script secure-logins ends that' ;;
    no) good 'Root can not log in over SSH' ;;
    *) good 'Root can log in over SSH only with a key' ;;
  esac
  more "Keys besides ours:${with_key:- none. Nobody but TaskWarrant gets in with a key}"
  weak=$(for who in $(people); do key_files "$who" | while read -r file; do ssh-keygen -lf "$file" 2>/dev/null | awk -v who="$who" '/\(DSA\)$/ || (/\(RSA\)$/ && $1 < 2048) { print who }'; done; done | sort -u | row)
  if ! have ssh-keygen; then dark 'whether a key is weak'; elif [ -n "$weak" ]; then bad "Weak keys: $weak" 'replace them with ed25519'; else good 'No key is weak'; fi
  if sshd -T 2>/dev/null | grep -qE '^kexalgorithms .*(mlkem768x25519|sntrup761x25519)'; then good 'SSH knows the new encryption'
  else bad 'SSH knows only the old encryption: what is recorded today could be read one day' 'upgrade OpenSSH to 8.9 or later. On Rocky, Alma and Red Hat 9: update-crypto-policies --set DEFAULT:PQ'; fi
fi
if [ -z "$root" ]; then dark 'accounts without a password'; else
  empty=$(awk -F: '$2 == "" { print $1 }' /etc/shadow | row)
  if [ -n "$empty" ]; then bad "Accounts without a password: $empty" 'lock them: passwd -l <user>'; else good 'No account is without a password'; fi
fi
rooted=$(awk -F: '$3 == 0 && $1 != "root" { print $1 }' /etc/passwd | row)
if [ -n "$rooted" ]; then bad "More accounts are root: $rooted" 'find out why. This is unusual'; else good 'Only root is root'; fi

part UPDATES
if [ -n "${SUPPORT_END:-}" ]; then ends=$SUPPORT_END
elif [ -r "/usr/share/distro-info/${ID:-}.csv" ]; then ends=$(awk -F, -v code="${VERSION_CODENAME:-}" 'NR == 1 { for (i = 1; i <= NF; i++) if ($i == "eol") at = i } $3 == code { print $at }' "/usr/share/distro-info/$ID.csv")
else ends=; fi
if [ -z "$ends" ]; then dark 'until when this version of the system gets updates. Look it up'
elif [ "$(printf '%s\n%s\n' "$today" "$ends" | sort | head -n 1)" = "$ends" ]; then bad "This version of the system gets no updates any more, since $ends" 'plan the upgrade to the next one, with a snapshot'
else good "This version of the system gets updates until $ends"; fi

if have apt-get; then
  age=$(find /var/lib/apt/lists -maxdepth 1 -type f -name '*Release' -mtime -7 2>/dev/null | head -n 1)
  # With new packages too: a new kernel is one.
  if ! list=$(ask 60 'apt-get -s -o Debug::NoLocking=1 upgrade --with-new-pkgs'); then dark 'which updates are waiting: apt-get reports an error. Run "apt-get update" and "apt-get -s upgrade" there, they say which'
  elif [ -z "$age" ]; then dark 'which updates are waiting: nobody has looked for new ones for a week (apt-get update)'
  else
    all=$(printf '%s\n' "$list" | grep -c '^Inst') safety=$(printf '%s\n' "$list" | grep '^Inst' | grep -ci 'security')
    if [ "$safety" -gt 0 ]; then bad "$all updates are waiting, $safety of them for security" 'apt-get upgrade --with-new-pkgs, or the script automatic-updates'
    else good "No security updates are waiting, and $all others"; fi
  fi
elif have dnf; then
  if safety=$(ask 100 'dnf -q updateinfo list --security'); then
    safety=$(printf '%s' "$safety" | grep -cE '(FEDORA|RLSA|ALSA|RHSA|ELSA)')
    if [ "$safety" -gt 0 ]; then bad "$safety security updates are waiting" 'dnf upgrade --security, or the script automatic-updates'; else good 'No security updates are waiting'; fi
  else dark 'which updates are waiting: dnf gave no answer'; fi
elif have apk; then
  if ! list=$(ask 60 'apk upgrade -s'); then dark 'which updates are waiting: apk reports an error. Run "apk upgrade -s" there, it says which'
  elif [ -z "$(find /var/cache/apk /etc/apk/cache /lib/apk /usr/lib/apk -name 'APKINDEX*' -mtime -7 2>/dev/null | head -n 1)" ]; then dark 'which updates are waiting: nobody has looked for new ones for a week (apk update)'
  else
    all=$(printf '%s\n' "$list" | grep -c Upgrading)
    if [ "$all" -gt 0 ]; then bad "$all updates are waiting" 'apk upgrade, or the script automatic-updates'; else good 'No updates are waiting'; fi
  fi
else dark 'which updates are waiting'; fi

# Without root the jobs of cron can't be read, so a "no" there means nothing.
if have apt-config; then apt_is_on && self=yes || self=no
elif have dnf; then dnf_is_on && self=yes || self=no
elif have apk; then if apk_is_on; then self=yes; elif [ -n "$root" ]; then self=no; else self=; fi
else self=; fi
case "$self" in yes) good 'Updates are installed by themselves' ;; no) bad 'Updates are not installed by themselves' 'the script automatic-updates switches that on, for security' ;; *) dark 'whether updates are installed by themselves' ;; esac

if [ -f /run/reboot-required ] || [ -f /var/run/reboot-required ]; then due=yes
elif have needs-restarting; then ask 60 'needs-restarting -r' >/dev/null && due=no || due=yes
elif have dnf && ask 60 'dnf needs-restarting --help' >/dev/null; then ask 60 'dnf -q needs-restarting -r' >/dev/null && due=no || due=yes
else
  # The newest kernel of this kind that is installed has to be the one that runs. On Alpine the old one is gone after an update.
  running=$(uname -r)
  newest=$(ls /boot 2>/dev/null | sed -n 's/^vmlinuz-\([0-9]\)/\1/p' | grep -e "-${running##*-}$" | sort -V | tail -n 1)
  if [ -n "$newest" ]; then [ "$newest" = "$running" ] && due=no || due=yes
  elif [ -n "$(ls /lib/modules 2>/dev/null)" ]; then [ -d "/lib/modules/$running" ] && due=no || due=yes
  else due=; fi
fi
case "$due" in yes) bad 'A restart is due, so some updates do not count yet' 'choose a good time for it' ;; no) good 'No restart is due' ;; *) dark 'whether a restart is due' ;; esac

part NETWORK
if [ -z "$root" ]; then dark 'whether a firewall runs'; else
  # One rule against one address closes nothing. Only what refuses all the rest counts. "4" and "6" are the kinds of addresses.
  wall= shut=
  if have ufw && ask 15 'ufw status verbose' | grep -qE '^Default: (deny|reject) \(incoming\)'; then wall=ufw shut=46
  elif have firewall-cmd && ask 15 'firewall-cmd --state' | grep -q '^running' && [ "$(ask 15 'firewall-cmd --get-default-zone')" != trusted ]; then wall=firewalld shut=46
  else
    have nft && shut=$(ask 15 'nft list ruleset' | awk '
      /^table / { kind = $2 == "inet" ? "46" : $2 == "ip" ? "4" : $2 == "ip6" ? "6" : "" }
      /hook input/ { inside = 1 }
      inside && (/policy drop/ || /^[ \t]*(counter packets [0-9]+ bytes [0-9]+ )?(drop|reject)( .*)?$/) { print kind }
      /^\t}/ { inside = 0 }' | tr -d '\n')
    [ -z "$shut" ] || wall=nftables
    for kind in 4 6; do
      tool=iptables; [ $kind = 4 ] || tool=ip6tables
      have $tool && ask 15 "$tool -S INPUT" | grep -qE '^(-P INPUT DROP|-A INPUT -j (DROP|REJECT)( .*)?)$' && shut=$shut$kind wall=${wall:-iptables}
    done
  fi
  # The fourth field is "00" for an address that the whole world can reach.
  outside=$(awk '$4 == "00" { print "yes"; exit }' /proc/net/if_inet6 2>/dev/null)
  case "$shut" in
    *4*6* | *6*4*) good "A firewall runs here: $wall. Ports of Docker go past it" ;;
    *4*) if [ -z "$outside" ]; then good "A firewall runs here: $wall. Ports of Docker go past it"; else bad "The firewall ($wall) stands only before IPv4, and this server has an address of IPv6 too" 'give it the same rules for IPv6'; fi ;;
    *) bad 'No firewall runs here that closes what was not opened' 'perhaps your provider has one in front. Otherwise close what nobody needs from outside' ;;
  esac
fi

# Docker can open a port without a program that listens there, and then only Docker knows it.
docker_ports() {
  have docker && ask 15 'docker ps --format "{{.Names}} {{.Ports}}"' | awk '{ for (i = 2; i <= NF; i++) if (split($i, side, "->") == 2) {
    sub(/,$/, "", side[2]); sub(/.*\//, "", side[2])
    where = port = side[1]; sub(/[^:]*$/, "", where); sub(/.*:/, "", port)
    last = split(port, range, "-"); for (one = range[1]; one <= range[last] + 0 && one < range[1] + 100; one++) print side[2], where one, $1 } }'
}
open=$(ports) || open=
open=$(printf '%s\n' "$open"; docker_ports)
# Not those that listen only for this computer.
open=$(printf '%s\n' "$open" | awk '$2 !~ /^(127\.|\[::1\]|::1:|\[::ffff:127\.)/ && $2 !~ /%lo:/ && NF { port = $2; sub(/.*:/, "", port); print port "/" substr($1, 1, 3), $3 }' | sort -u | sort -n)
if [ -z "$open" ]; then dark 'which ports are open'; else
  more "Open to the network: $(printf '%s\n' "$open" | awk '{ print $1 "(" $2 ")" }' | head -n 60 | row)"
  risky=$(printf '%s\n' "$open" | awk '
    BEGIN { split("2375 Docker,2379 etcd,3306 MySQL,5432 PostgreSQL,6379 Redis,9200 Elasticsearch,11211 memcached,27017 MongoDB,1433 SQL-Server,5984 CouchDB,8086 InfluxDB,9000 MinIO-or-PHP,2049 NFS,445 Samba,139 Samba,111 rpcbind,23 telnet,21 FTP,3389 remote-desktop,5900 VNC", list, ",")
            for (i in list) { split(list[i], pair, " "); name[pair[1]] = pair[2] } }
    { split($1, at, "/"); if (at[1] in name) print at[1] " (" name[at[1]] ")" }' | sort -un | tr '\n' ',' | sed 's/,$//; s/,/, /g')
  if [ -n "$risky" ]; then bad "Open to the network, and seldom meant for everybody: $risky" 'let it listen on 127.0.0.1 or in a network of its own, or close it in front. From Docker: publish it as 127.0.0.1:<port>:<port>'; else good 'No database or the like is open to the network'; fi
fi

part INSIDE
if ! have docker; then :
elif ! ask 15 'docker ps -q' >/dev/null; then dark 'Docker: it does not answer, or not to this user'
elif ! list=$(ask 60 'docker ps -q | xargs -r docker inspect --format "{{.Name}} privileged={{.HostConfig.Privileged}} pid={{.HostConfig.PidMode}} caps={{.HostConfig.CapAdd}} {{range .Mounts}}from={{.Source}} {{end}}"'); then dark 'whether a container could take over the server: Docker reports an error'
else
  powerful=$(printf '%s\n' "$list" | awk '
    / privileged=true / || / pid=host / || /[ [](CAP_)?(ALL|SYS_ADMIN|SYS_MODULE|SYS_RAWIO|DAC_READ_SEARCH)[] ]/ || / from=(\/|\/(etc|root|boot|dev|usr|var|home|proc|sys|run|var\/run|var\/lib|var\/lib\/docker|run\/docker\.sock|var\/run\/docker\.sock)) / { sub(/^\//, "", $1); print $1 }' | head -n 30 | row)
  if [ -n "$powerful" ]; then bad "These containers could take over or read the whole server: $powerful" 'they are privileged, or hold the socket of Docker or folders of the system. Some need it, such as Portainer, Traefik or a monitor: then keep them up to date and away from the network'; else good 'No container could take over the server by its settings'; fi
  members=$(getent group docker | cut -d: -f4)
  [ -z "$members" ] || more "In the group docker, which is as much as root: $members"
fi
if [ -z "$root" ]; then dark 'files that everybody can change'; else
  loose=$(ask 30 'find /etc /usr/local/bin /usr/local/sbin /root -xdev -type f -perm -0002' | head -n 10 | row)
  if [ -n "$loose" ]; then bad "Everybody can change these files: $loose" 'chmod o-w <file>'; else good 'No settings or programs can be changed by everybody'; fi
fi
clock=
if have timedatectl && [ -n "$systemd" ]; then clock=$(ask 15 'timedatectl show -p NTPSynchronized --value'); fi
if [ "$clock" != yes ] && have chronyc; then ask 15 'chronyc -n tracking' | grep -q '^Leap status *: Normal' && clock=yes; fi
if [ "$clock" != yes ] && ps 2>/dev/null | grep -qE '[n]tpd'; then clock=yes; fi
# Right after a start, or an update of its service, no time server has answered yet.
if [ "$clock" = no ] && for unit in chrony chronyd systemd-timesyncd ntpsec ntpd; do systemctl -q is-active $unit 2>/dev/null && systemctl show -p ActiveEnterTimestampMonotonic --value $unit; done |
  awk -v up="$(cut -d. -f1 /proc/uptime)" 'up - $1 / 1000000 < 600 { new = 1 } END { exit !new }'; then clock=new; fi
if [ "$clock" = yes ]; then good 'The clock is kept right'; elif [ "$clock" = new ]; then dark 'whether the clock is kept right: its service started a few minutes ago. Look again later'; elif [ -n "$clock" ]; then bad 'The clock is not kept right, so logs and codes can be wrong' 'switch on chrony or systemd-timesyncd'; else dark 'whether the clock is kept right'; fi
[ -n "$found" ] || all || echo 'OK        No problem was found'
exit 0
