#!/usr/bin/env bash
# Rebuild the demo battles for the web viewer: requests from the real game designs (Python), then recordings (the engine).
# Writes web/public/demos/. Run after changing the demos or any rule of the engine (also raise ENGINE_VERSION then).
set -euo pipefail
cd "$(dirname "$0")/.."
scripts/py3 run python scripts/make_demo_battles.py
scripts/node run npm run build -w engine-cli >/dev/null 2>&1
scripts/node run sh -c '
  set -e
  rules=$(ls web/public/demos/rules/*.json | head -1)
  for f in web/public/demos/*.request.json; do
    name=$(basename "$f" .request.json)
    node engine-cli/dist/cli.bundle.mjs --rules-file "$rules" --recording-file "web/public/demos/$name.recording.json.gz" < "$f" \
      | node -e "let s=\"\";process.stdin.on(\"data\",d=>s+=d).on(\"end\",()=>{const r=JSON.parse(s);if(!r.ok){console.error(r.error);process.exit(1)}console.log(\"$name\",r.result.ticks,\"ticks\",r.stats.elapsedMs,\"ms\")})"
  done'
ls -l web/public/demos | awk '{print $5, $9}'
