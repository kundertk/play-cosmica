#!/usr/bin/env bash
# Run the TypeScript engine (the deployed bundle) on the fixture requests and keep its answers as
# schema/fixtures/<name>.engine-result.json. The Python tests apply these to a galaxy, so the real engine's
# output shape is checked by the Python side. Run after any rule change in the engine:
#   scripts/node run npm run build && scripts/make_engine_samples.sh
set -euo pipefail
cd "$(dirname "$0")/.."
for name in even-2v2 lopsided-with-transports; do
  scripts/node run sh -c "node engine-cli/dist/cli.bundle.mjs --rules-file schema/fixtures/rules.json < schema/fixtures/$name.request.json" \
    | python3 -c "
import json, sys
response = json.load(sys.stdin)
assert response['ok'], response
json.dump(response['result'], open('schema/fixtures/$name.engine-result.json', 'w'), indent=1, sort_keys=True)
open('schema/fixtures/$name.engine-result.json', 'a').write('\n')
print('wrote $name.engine-result.json', response['result']['ticks'], 'ticks')
"
done
