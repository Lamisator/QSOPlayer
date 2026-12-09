#!/usr/bin/env bash
# deploy.sh [root@k-inf1-server.kloeck-it.de] [/srv/docker/qsoplayer]
# Publishes web/ as the browser-only QSOPlayer at https://qsoplayer.dm2lap.com.
set -euo pipefail
HOST=${1:-root@k-inf1-server.kloeck-it.de}
DIR=${2:-/srv/docker/qsoplayer}
cd "$(dirname "$0")/.."
FILES="index.html app.js standalone.js style.css icon.svg boombox.js boombox.glb vendor"
for f in $FILES; do [ -e "web/$f" ] || { echo "web/$f missing" >&2; exit 1; }; done
ssh -o BatchMode=yes "$HOST" "mkdir -p $DIR/site.new && rm -rf $DIR/site.new/*"
tar -C web -cf - $FILES | ssh -o BatchMode=yes "$HOST" "tar -C $DIR/site.new -xf -"
# nginx.conf is bind-mounted as a single file: overwrite it in place (same inode), never replace it
tar -C deploy -cf - docker-compose.yml nginx.conf | ssh -o BatchMode=yes "$HOST" "set -e; mkdir -p $DIR/.incoming; tar -C $DIR/.incoming -xf -; cp $DIR/.incoming/docker-compose.yml $DIR/; touch $DIR/nginx.conf; cat $DIR/.incoming/nginx.conf > $DIR/nginx.conf; rm -rf $DIR/.incoming"
# swap the files inside ./site (the directory itself is bind-mounted, so it must stay)
ssh -o BatchMode=yes "$HOST" "set -e; cd $DIR; mkdir -p site; find site -mindepth 1 -delete; cp -a site.new/. site/; rm -rf site.new; docker compose up -d --remove-orphans; docker compose exec -T web nginx -t -q && docker compose exec -T web nginx -s reload; docker compose ps --format '{{.Name}} {{.Status}}'"
echo "deployed – https://qsoplayer.dm2lap.com/"
