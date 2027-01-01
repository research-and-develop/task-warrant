/** Programs that only pretend, for what can't run in a container. Each one gives away the secret when it is asked for more than it should be. */
export const SECRET = 'geheim-4711-geheim';

const program = (name: string, answers: string): string => `cat > /usr/local/bin/${name} <<'PRETEND'\n#!/bin/sh\n${answers}\nPRETEND\nchmod 755 /usr/local/bin/${name}`;

/** `docker`, with a container that could take over the server. */
export const DOCKER = program('docker', `case "$*" in
  'ps -q') echo c1 ;;
  "ps -a --format {{.Names}} | {{.Image}} | {{.Status}} | {{.Ports}}") echo 'shop-db | postgres:17@sha256:0123456789abcdef | Up 3 days | 0.0.0.0:5432->5432/tcp'; echo 'portainer | portainer/portainer-ce:2 | Up 3 days | ' ;;
  'ps --format {{.Names}} {{.Ports}}') echo 'shop-db 0.0.0.0:5430-5432->5430-5432/tcp, [::]:5430-5432->5430-5432/tcp'; echo 'cache 127.0.0.1:6379->6379/tcp' ;;
  'compose ls -q') echo shop ;;
  'volume ls -q') echo v1; echo v2 ;;
  'info --format {{.Swarm.LocalNodeState}}') echo active ;;
  'node ls --format'*) echo 'web-01 (Ready Leader)'; echo 'web-02 (Ready )' ;;
  'stack ls --format {{.Name}}') echo shop ;;
  'service ls --format'*) echo 'shop_web | nginx:1.29 | 2/2 | *:443->443/tcp' ;;
  'inspect --format {{.Name}} privileged={{.HostConfig.Privileged}} pid={{.HostConfig.PidMode}} caps={{.HostConfig.CapAdd}} {{range .Mounts}}from={{.Source}} {{end}} c1') echo '/shop-db privileged=false pid= caps=[NET_ADMIN] from=/srv/shop/db '; echo '/portainer privileged=false pid= caps=[] from=/var/run/docker.sock '; echo '/monitor privileged=false pid= caps=[] from=/ '; echo '/tunnel privileged=false pid= caps=[CAP_SYS_ADMIN] ' ;;
  --version) echo 'Docker version 29.1.3, build 0000000' ;;
  *) echo "${SECRET} $*" ;;
esac`);

/** `nginx`, with a configuration that holds passwords at the usual places. */
export const NGINX = program('nginx', `case "$*" in
  -v) echo 'nginx version: nginx/1.29.4' >&2 ;;
  -T) printf 'server {\\n  listen 443 ssl;\\n  server_name shop.example www.shop.example;\\n  # server_name ${SECRET}.example;\\n  proxy_pass http://app:${SECRET}@10.0.0.2/;\\n  proxy_set_header Authorization "${SECRET}";\\n}\\nserver {\\nserver_name one.example; set $api_key ${SECRET};\\n}\\n' ;;
  *) echo "${SECRET} $*" ;;
esac`);

/** A clock that no time server has set yet, kept by `chrony`, which started so many seconds ago. */
export const CLOCK = (age: number): string => `${program('timedatectl', 'echo no')}\n${program('systemctl', `case "$*" in
  '-q is-active chrony') exit 0 ;;
  '-q is-active '*) exit 3 ;;
  'show -p ActiveEnterTimestampMonotonic --value chrony') awk '{ printf "%.0f\\n", ($1 - ${age}) * 1000000 }' /proc/uptime ;;
  *) exec /usr/bin/systemctl "$@" ;;
esac`)}`;

export const UFW = program('ufw', "echo 'Status: active'; echo 'Default: deny (incoming), allow (outgoing), disabled (routed)'");
/** `nft`, with these rules for what comes in. */
export const NFT = (policy: string, rule: string): string => program('nft', `printf 'table inet filter {\\n\\tchain input {\\n\\t\\ttype filter hook input priority filter; policy ${policy};\\n\\t\\t${rule}\\n\\t}\\n}\\n'`);
export const GONE = (...names: readonly string[]): string => names.map((name) => `rm -f /usr/local/bin/${name}`).join('\n');
