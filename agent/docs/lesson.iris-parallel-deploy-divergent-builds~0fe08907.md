<!-- @scry.entry
id: lesson.iris-parallel-deploy-divergent-builds~0fe08907
kind: pattern
status: active
weight: 0.9
tags:
  - "topic:deploy"
  - "deploy"
  - "topic:iris"
  - "iris"
  - "scope:ops"
  - "ops"
  - "topic:multi-instance"
  - "multi-instance"
summary: >
  When multiple iris-worker instances are active concurrently and each deploys
  its own build, they can race and deploy different builds, causing the
  IrisConversationDO to log "stale instance detected" and close all sockets
  (1012) every few seconds. Observed 2026-12-11T21:28Z: two instances deployed
  builds referencing stored=b6f1ee0 and incoming=0ca71af alternately; every
  user connection was evicted in a loop. The fix is the land lock
  (iris-land.lock): all deploys serialize under flock, so only one build is
  live at any moment. Never deploy outside the land lock. Also: parallel deploy
  race, stale instance loop, 1012 close, IrisConversationDO stored incoming
  mismatch, iris-land.lock, concurrent deploys, multi-instance iris-worker,
  deploy serialization, 21:28 outage, socket eviction loop.
rationale: >
  Prevents the socket-eviction loop caused by two iris-worker instances
  deploying mismatched builds simultaneously. The 2026-12-11 outage had
  two contributors; this lesson covers the second one (the parallel deploy
  race that preceded the unquoted-define crash).
applies: >
  deploying iris from multiple iris-worker instances, debugging 1012 close
  loops, investigating stale-instance log spam, reviewing iris-land.lock
  usage, coordinating parallel builds
seeded_questions:
  - "iris stale instance detected stored incoming mismatch"
  - "1012 close every 2 seconds iris"
  - "parallel iris-worker deploys racing each other"
  - "how to prevent concurrent deploys from different instances"
  - "iris-land.lock purpose"
  - "IrisConversationDO stale instance loop"
@scry.entry.end -->

# Lesson: parallel deploys create a stale-instance eviction loop

## What happened

**2026-12-11T21:28Z** — in the minute before the unquoted-define outage,
two iris-worker instances were deploying different builds nearly
simultaneously. The IrisConversationDO logged:

```
stale instance detected: stored=b6f1ee0 incoming=0ca71af — closing all sockets (1012)
```

every ~2 seconds. Each new deploy pushed the DO to close all WebSocket
connections, reconnect clients would hit the other instance's build, and
the loop repeated.

## Why it happens

The iris Worker uses `IRIS_BUILD_ID` to detect stale DO instances. When
the Worker restarts (after a deploy), the DO compares its stored build ID
with the new Worker's build ID. If they differ, it closes all sockets with
code 1012 (Service Restart) to force clients onto the new code.

If two instances deploy A and B in rapid succession (A lands, B lands a
few seconds later), the DO toggles between stored=A/incoming=B and
stored=B/incoming=A — closing all sockets on every oscillation.

## The fix

The land lock at `/home/prmichaelsen/.acp/projects/iris/.git/iris-land.lock`
serializes all deploys:

```sh
flock /home/prmichaelsen/.acp/projects/iris/.git/iris-land.lock bash -c '
  git fetch origin
  git rebase origin/main
  # re-run fast tests if rebase brought new commits
  git push origin HEAD:main
  # BUILD and DEPLOY here, after the push
  bash scripts/deploy.sh
'
```

Only one instance can hold the lock at a time. The sequence is:
rebase → push → build → deploy. By the time an instance deploys, every
earlier commit is already in the build, and no later instance will
deploy a conflicting build ID until this one completes.

## Rule

**All deploys must hold `iris-land.lock`.** An instance that deploys
outside the lock can race with another instance and trigger the
eviction loop, degrading or blocking all active users.
