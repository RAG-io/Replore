/**
 * Section 6.3: Lua scripts for atomic quota reserve and refund.
 * Every command executes atomically inside Redis to eliminate race conditions.
 */

export const RESERVE_COUNTER_LUA = `
local units = tonumber(ARGV[1])
local used = redis.call('INCRBY', KEYS[1], units)
if used == units then redis.call('EXPIRE', KEYS[1], tonumber(ARGV[3])) end
if used > tonumber(ARGV[2]) then
  redis.call('DECRBY', KEYS[1], units)
  return {0, used - units}
end
return {1, used}
`;

export const RESERVE_SET_MEMBER_LUA = `
if redis.call('SISMEMBER', KEYS[1], ARGV[1]) == 1 then
  return {1, redis.call('SCARD', KEYS[1]), 0}
end
local n = redis.call('SCARD', KEYS[1])
if n >= tonumber(ARGV[2]) then return {0, n, 0} end
redis.call('SADD', KEYS[1], ARGV[1])
if n == 0 then redis.call('EXPIRE', KEYS[1], tonumber(ARGV[3])) end
return {1, n + 1, 1}
`;
