-- Auth rate limiting counters (D1-based, per route+key+window)
-- key: "route:type:hash" e.g. "login_ip:sha:a1b2c3d4"
-- window_start: unix timestamp floor of the rate-limit window
-- count: number of attempts in this window
CREATE TABLE IF NOT EXISTS auth_rate_limits (
  key TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (key, window_start)
);
