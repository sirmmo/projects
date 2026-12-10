#!/bin/sh
# Weekly entry point for tools/metrics.py: bring the clone up to date, measure,
# and push data/metrics.csv if anything changed. Installed as
# /etc/cron.d/projects-metrics; logs to /var/log/projects-metrics.log.
set -e
cd "$(dirname "$0")/.."
export PATH="/usr/local/bin:/usr/bin:/bin:$PATH"
echo "== $(date -Is)"
git pull -q --rebase
python3 tools/metrics.py --commit
