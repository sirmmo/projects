#!/bin/sh
# Weekly entry point for tools/metrics.py: bring the clone up to date, measure,
# and push data/metrics.csv if anything changed. Installed as
# /etc/cron.d/projects-metrics; logs to /var/log/projects-metrics.log.
set -e
cd "$(dirname "$0")/.."
export PATH="/usr/local/bin:/usr/bin:/bin:$PATH"
echo "== $(date -Is)"
# The clone is also where changes wait for review: never publish them along
# with the metrics. Skip the run while anything local is not on origin yet.
git fetch -q origin
if [ -n "$(git status --porcelain --untracked-files=no)" ] || [ -n "$(git rev-list origin/main..HEAD)" ]; then
  echo "skipped: local commits or changes not on origin/main yet"
  git status -sb | head -1
  exit 0
fi
git pull -q --rebase
python3 tools/metrics.py --commit
