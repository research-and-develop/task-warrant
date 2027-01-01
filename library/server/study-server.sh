# Runs on the server, in any sh, after ports.sh, and only reads. What it prints is for an agent, so it is short.
export LC_ALL=C PATH="$PATH:/usr/local/bin:/usr/local/sbin:/usr/sbin:/sbin"

have() { command -v "$1" >/dev/null 2>&1; }
part() { printf '\n== %s\n' "$1"; }
# At most so many lines, and how many more there are.
most() { awk -v most="$1" 'NR <= most { print substr($0, 1, 160) } END { if (NR > most) print "... and " NR - most " more" }'; }
# A list in one line.
row() { tr '\n' ' ' | sed 's/ *$//'; echo; }
not_seen() { echo "NOT SEEN: $*"; }
is_root() { [ "$(id -u)" = 0 ]; }
# A program that doesn't answer must not hold up the rest.
ask() { timeout 15 "$@" 2>/dev/null </dev/null; }

part SYSTEM
( . /etc/os-release 2>/dev/null; echo "system: ${PRETTY_NAME:-unknown}" )
echo "kernel: $(uname -sr), $(uname -m)"
echo "processors: $(grep -c ^processor /proc/cpuinfo)"
awk '/^MemTotal/ { total = $2 } /^MemAvailable/ { free = $2 } /^SwapTotal/ { swap = $2 } END { printf "memory: %.1f GB, %.1f GB of it free. Swap: %.1f GB\n", total / 1048576, free / 1048576, swap / 1048576 }' /proc/meminfo
awk '{ printf "up for: %d days\n", $1 / 86400 }' /proc/uptime
echo "load: $(cut -d' ' -f1-3 /proc/loadavg)"
have systemd-detect-virt && echo "kind of computer: $(systemd-detect-virt 2>/dev/null)"
echo "time: $(date '+%Y-%m-%d %H:%M %Z')"
is_root || not_seen 'whatever needs sudo: this user has none without a password'

part DISKS
df -P -k 2>/dev/null | awk 'NR > 1 && $1 !~ /^(tmpfs|devtmpfs|udev|overlay|shm|none|efivarfs)$/ && $6 !~ /^\/(proc|sys|dev|run|snap|etc\/(hosts|hostname|resolv.conf))(\/|$)/ { printf "%s: %s of %.0f GB used\n", $6, $5, $2 / 1048576 }' | most 20

part NETWORK
if have ip; then ip -o addr show 2>/dev/null | awk '$2 !~ /^(lo|veth|br-)/ && $4 !~ /^fe80/ { print $2 ": " $4 }' | most 20; else not_seen 'the addresses: there is no "ip"'; fi

part 'OPEN PORTS'
echo '(0.0.0.0, * and :: mean every network. docker-proxy: a container, see below)'
if open=$(ports); then printf '%s\n' "$open" | sort -u | most 60; else not_seen 'there is neither "ss" nor "netstat"'; fi

part SERVICES
if [ -d /run/systemd/system ]; then
  echo "run: $(ask systemctl list-units --type=service --state=running --no-legend --plain | awk '{ sub(/\.service$/, "", $1); print $1 }' | most 60 | row)"
  echo "failed: $(ask systemctl list-units --type=service --state=failed --no-legend --plain | awk '{ print $1 }' | most 20 | row)"
  echo "timers: $(ask systemctl list-timers --no-legend --plain | grep -o '[^ ]*\.timer' | sort -u | most 40 | row)"
elif have rc-status; then
  echo "run: $(ask rc-status --all --format ini | awk '$3 == "started" { print $1 }' | sort -u | most 60 | row)"
  echo "failed: $(ask rc-status --all --format ini | awk '$3 == "crashed" { print $1 }' | sort -u | most 20 | row)"
else not_seen 'this system starts its services in a way that is not known here'; fi

part 'CRON JOBS'
echo '(how many lines, not what they say)'
for file in /etc/crontab /etc/crontabs/* /etc/cron.d/* /var/spool/cron/crontabs/* /var/spool/cron/*; do
  [ -f "$file" ] && [ -r "$file" ] && awk -v file="$file" '!/^[ \t]*(#|$)/ && !/^[ \t]*[A-Za-z_]+[ \t]*=/ { n++ } END { if (n) print file ": " n }' "$file"
done | sort -u | most 30
for folder in hourly daily weekly monthly; do for where in /etc/cron.$folder /etc/periodic/$folder; do
  [ -d "$where" ] && [ -n "$(ls "$where")" ] && echo "$where: $(ls "$where" | most 20 | row)"
done; done
is_root || not_seen 'those of other users'

for docker in docker podman; do
  have $docker || continue
  part "CONTAINERS ($docker)"
  if ! ask $docker ps -q >/dev/null; then not_seen "$docker doesn't answer, or not to this user"; continue; fi
  echo 'name | image | state | ports'
  ask $docker ps -a --format '{{.Names}} | {{.Image}} | {{.Status}} | {{.Ports}}' | sed 's/@sha256:[0-9a-f]*//' | most 60
  echo "projects of compose: $(ask $docker compose ls -q | most 40 | row)"
  echo "volumes: $(ask $docker volume ls -q | wc -l)"
  [ $docker = docker ] && [ "$(ask docker info --format '{{.Swarm.LocalNodeState}}')" = active ] || continue
  part SWARM
  echo "nodes: $(ask docker node ls --format '{{.Hostname}} ({{.Status}} {{.ManagerStatus}})' | sed 's/ )$/)/' | most 30 | row)"
  echo "stacks: $(ask docker stack ls --format '{{.Name}}' | most 40 | row)"
  echo 'service | image | copies | ports'
  ask docker service ls --format '{{.Name}} | {{.Image}} | {{.Replicas}} | {{.Ports}}' | sed 's/@sha256:[0-9a-f]*//' | most 60
done

part 'WEB SITES'
# Only these names, out of files that may hold anything.
if have nginx; then
  echo "nginx: $(nginx -v 2>&1 | grep -o 'nginx/[0-9.]*')"
  if is_root; then ask nginx -T | awk '$1 == "server_name" { for (i = 2; i <= NF && $i !~ /^#/; i++) { last = sub(/;.*/, "", $i); if ($i ~ /^[A-Za-z0-9.*_-]+$/ && $i != "_") print "   " $i; if (last) break } }' | sort -u | most 60; else not_seen 'its sites'; fi
fi
for apache in apache2ctl apachectl; do
  have $apache || continue
  echo "$(ask $apache -v | head -n 1)"
  ask $apache -S | grep -oE '(namevhost|alias|default server) [A-Za-z0-9.*_-]+' | awk '{ print "   " $NF }' | sort -u | most 60
  break
done
have caddy && echo "caddy: $(ask caddy version | cut -d' ' -f1). Its sites are not read"
have nginx || have apache2ctl || have apachectl || have caddy || echo 'none outside of containers'

part PROGRAMS
version() { have "$1" && echo "$1: $("$@" 2>&1 </dev/null | head -n 1 | grep -oE '[0-9]+(\.[0-9]+)+' | head -n 1)"; }
{ version docker --version; version podman --version; version psql --version; version mysql --version; version mariadb --version; version redis-server --version; version mongod --version; version sqlite3 --version
  version node --version; version python3 --version; version php --version; version java -version; version go version; version ruby --version; version git --version; version certbot --version; version k3s --version; version kubectl version --client; } | most 30

part PEOPLE
echo '(who can have a shell)'
getent passwd | awk -F: '$7 !~ /(nologin|false|sync|shutdown|halt)$/ { print $1 " (" $6 ")" }' | most 40

part FOLDERS
for where in /srv /opt /var/www /home /data; do
  [ -d "$where" ] && [ -r "$where" ] && [ -n "$(ls "$where")" ] && echo "$where: $(ls "$where" | most 30 | row)"
done
exit 0
