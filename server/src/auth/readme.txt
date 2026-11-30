Create a sessions table with additional device information:
Column	        Purpose
token_hash	    Hashed session token (primary key)
user_id	        Associated user
device_id	    Stable, random device identifier
user_agent	    Browser and OS information
expires_at	    Session expiration
created_at	    Login timestamp


A device_id is a random, unique identifier assigned to a browser installation so your application can recognize it when the user logs in again.

It is not the user's ID, session ID, or actual hardware ID.
Example
Suppose a user opens your application in Chrome on their laptop.

Your application generates a random device ID:
device_id = "dev_a8f91c72..."


You store this ID in a separate cookie.

When the user logs in again using the same Chrome browser:
1. Browser sends the existing device_id cookie.
2. Backend finds the existing device.
3. Backend revokes its previous session.
4. Backend creates a new session.
5. Backend replaces the session cookie.




# User registration : after registration sucessfull also logs in immediately so user doesn't have to login again (one time thing)