#!/usr/bin/env bash
# Runs the backend suites in parallel, each on its own throwaway database.
# Needs Postgres on 127.0.0.1:5432 (cd demo && node db.mjs). Exit code is non-zero if any part fails.
# DB_PREFIX lets two people run this at once without sharing databases.
set -u
cd "$(dirname "$0")/../backend"
OUT="${TEST_LOG_DIR:-$(mktemp -d)}"; PREFIX="${DB_PREFIX:-nft_test}"; mkdir -p "$OUT"
run() {
  local n=$1; shift
  export DATABASE_URL="postgresql://nftp:nftp_dev@127.0.0.1:5432/${PREFIX}_$n"
  npx prisma db push --force-reset --skip-generate >"$OUT/push-$n.log" 2>&1 || { echo "$n: schema push failed ($OUT/push-$n.log)"; return 1; }
  npx jest "$@" >"$OUT/$n.log" 2>&1; local rc=$?
  echo "== $n exit $rc  $(grep -E '^Tests:' "$OUT/$n.log")  log: $OUT/$n.log"
  [ $rc -eq 0 ] || grep -E '^  ●' "$OUT/$n.log" | sort -u | head -20
  return $rc
}
pids=()
run unit tests/unit --maxWorkers=4 & pids+=($!)
for k in 1 2 3; do run "int$k" tests/integration --runInBand --shard="$k/3" & pids+=($!); done
fail=0; for p in "${pids[@]}"; do wait "$p" || fail=1; done; exit $fail
