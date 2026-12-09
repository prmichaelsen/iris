-- 0059: prompt-cache token columns on turn_usage
-- Records cache_read_input_tokens and cache_creation_input_tokens from
-- every Anthropic API response so prompt-caching savings are visible in
-- billing analytics and are priced correctly.
--
-- Cache read tokens: 0.1× input price (Anthropic docs, claude-opus-4-7)
-- Cache write tokens: 1.25× input price (5-minute TTL)
--
-- Defaults to 0 — existing rows are pre-caching and correctly bill 0.

ALTER TABLE turn_usage ADD COLUMN cache_read_input_tokens    INTEGER NOT NULL DEFAULT 0;
ALTER TABLE turn_usage ADD COLUMN cache_creation_input_tokens INTEGER NOT NULL DEFAULT 0;
