implementing NestMiddleware interface makes it middleware

1. NestJS middleware – intercepts incoming HTTP requests.
2. Express Rate Limit – decides whether a request should be allowed or rejected.
3. Custom Redis store – stores and manages rate-limit counters using Redis.

# Lua Script

GET – Redis String
    A Redis String stores one value against one key.
        SET user:123 "Sam"
        GET user:123
      Output:
        "Sam"

HGET – Redis Hash
    A Redis Hash stores multiple field-value pairs under one key.
        HSET user:123 name "Sam"
        HSET user:123 age 25
        HSET user:123 locked 1
      To retrieve a particular field:
        HGET user:123 name
      Output:
        "Sam"
1. incrementIpScript 
     " 
        const incrementIpScript = `
            local count = redis.call('INCR', KEYS[1])
            if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
            return {count, redis.call('PTTL', KEYS[1])}
        `;
     "
   * local count = redis.call('INCR', KEYS[1])
      - KEYS[1] is the Redis key.
      - INCR increments the integer stored at that key by 1.
      - If the key doesn't exist, Redis creates it with an initial value of 1.

   * Set expiration only on the first request
       " if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end "
      - PEXPIRE sets the key's expiration in milliseconds.
      - Suppose ARGV[1] = 60000. That means the key expires after 60 seconds.
      - count == 1, Only apply expiration time for 1st request (next request will keep same expiration time)

   * Return the counter and remaining TTL 
        " return {count, redis.call('PTTL', KEYS[1])} "
      - count: Current number of requests.
      - PTTL: Remaining expiration time in milliseconds.

2. decrementIpScript
    " 
        const decrementIpScript = `
          local count = tonumber(redis.call('GET', KEYS[1]) or '0')
          if count > 0 then redis.call('DECR', KEYS[1]) end
          return 0
        `;
    "
   * Get the current counter
        "local count = tonumber(redis.call('GET', KEYS[1]) or '0')"
     - GET retrieves the value stored against the Redis key.
     - If the key doesn't exist, Redis returns nil or, '0' substitutes 0 when the key doesn't exist.
     - tonumber() converts the string into a Lua number.
   * Check whether the counter is greater than zero (end ends if statement)
        "if count > 0 then redis.call('DECR', KEYS[1]) end"
     - If the counter is greater than zero, decrement it by one.
   * Return zero

3. checkLockScript
    "
     if redis.call('HGET', KEYS[1], 'locked') == '1' then
        return {1, redis.call('PTTL', KEYS[1])}
     end
     return {0, 0}
    "
   * if redis.call('HGET', KEYS[1], 'locked') == '1' then 
     - HGET retrieves a field from a Redis Hash.
     - KEYS[1] is the Redis hash key.
     - 'locked' is the field name.
     - '1' means the entity is locked.
     
   * return {1, redis.call('PTTL', KEYS[1])}
     - If the entity is locked, return an array containing:
        - 1 → Indicates that the entity is locked.
        - PTTL → Remaining expiration time in milliseconds.
   * end
     - Closes the if block.

   * return {0, 0}
     - if the locked field isn't "1", return: [0, 0]
        - Meaning: 
            Entity is not locked.
            No remaining lock duration is reported.

4. recordActionScript
    - This is the main Redis Lua script for recording requests and automatically locking an IP when it reaches the rate limit.
        " 
            const recordActionScript = `
                if redis.call('HGET', KEYS[1], 'locked') == '1' then
                  return {1, 0, redis.call('PTTL', KEYS[1])}
                end
    
                local count = redis.call('HINCRBY', KEYS[1], 'count', 1)

                local locked = 0
                if count >= tonumber(ARGV[1]) then locked = 1 end

                redis.call('HSET', KEYS[1], 'locked', locked)
                redis.call('PEXPIRE', KEYS[1], ARGV[2])

                return {
                  locked,
                  math.max(0, tonumber(ARGV[1]) - count),
                  redis.call('PTTL', KEYS[1])
                }
            `;
        "
    * Check whether the IP is already locked
         "if redis.call('HGET', KEYS[1], 'locked') == '1' then return {1, 0,  redis.call('PTTL', KEYS[1])} end "
        - This retrieves the locked field from the Redis Hash.
        - If its value is 1, the IP is already locked.
        - It immediately returns :  [1, 0, remainingTTL]
            - 1 => IP is locked, 
            - 0 => No requests remaining

    * Increment the request counter
         "local count = redis.call('HINCRBY', KEYS[1], 'count', 1)"
        - HINCRBY increments a numeric field inside a Redis Hash.
        - If the count field doesn't exist, Redis initializes it to zero and then increments it to one.

    * Check whether the request limit is reached
         "local locked = 0
            if count >= tonumber(ARGV[1]) then locked = 1 end"
        - ARGV[1] = Maximum allowed requests.
        - tonumber() converts the argument from a string into a Lua number.
        - locked = 0 means not locked.
        - locked = 1 means locked.
    
5. clearFailuresScript
    "   
        const clearFailuresScript = `
          if redis.call('HGET', KEYS[1], 'locked') == '1' then
            return {1, redis.call('PTTL', KEYS[1])}
          end

          redis.call('DEL', KEYS[1])

          return {0, 0}
        `;
    "
    * Check whether the IP is locked
         " if redis.call('HGET', KEYS[1], 'locked') == '1' then "
        - Retrieves the locked field from the Redis Hash.
        - If locked == 1, the IP is already locked.
    * Return if locked
         " return {1, redis.call('PTTL', KEYS[1])}" 
        - Returns two values: [1, 45000]
            - 1 → IP is locked.
            - 45000 → Lock expires in 45 seconds.
    * Delete the Redis key if not locked
         " redis.call('DEL', KEYS[1]) "
        - If the IP is not locked, delete its entire Redis key.
        - Both count and locked are removed because they belong to the same Hash.
    * Return success
         " return {0, 0} "
        - Meaning:
            - IP is not locked.
            - No remaining lock duration.