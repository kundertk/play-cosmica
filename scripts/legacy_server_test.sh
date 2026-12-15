#!/usr/bin/env bash
# Runs INSIDE the legacy container (via `scripts/legacy server-test`).
# Generates a galaxy, starts the old server, probes it over XML-RPC, then cleans up.
set -u
cd /app/Server
mkdir -p /root/.anw
# Server/main.py refuses to start without this profile (no [Email] section = email disabled)
printf '[CosmicaServer]\nserveruser = test\nserverpass = test\n' > /root/.anw/server.config
rm -rf ../Database/COSMICA1
python ../scripts/legacy_gen_galaxy.py COSMICA1 2>&1 | tail -1 || exit 1
python main.py -d COSMICA1 -o 8000 -e 0 -s 1 > /tmp/server.log 2>&1 &
SERVER_PID=$!
for i in $(seq 1 30); do
  python -c "import socket;socket.create_connection(('localhost',8000),1)" 2>/dev/null && break
  sleep 1
done
python ../scripts/legacy_probe.py 8000 COSMICA1
STATUS=$?
echo "---- server log (tail) ----"; grep -m1 "Ship battles run" /tmp/server.log; tail -15 /tmp/server.log
kill $SERVER_PID 2>/dev/null; wait $SERVER_PID 2>/dev/null
rm -rf ../Database/COSMICA1 client.data
exit $STATUS
