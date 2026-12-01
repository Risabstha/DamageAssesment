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



## Implement Email Verification Using Secure Verification Links

I want to implement email verification during user registration in the existing NestJS application using email verification links instead of OTP.

Before making changes, examine the existing project architecture, authentication flow, database entities, repositories, services, configuration, and email-related functionality. Follow the existing coding conventions and architectural patterns. Avoid unnecessary changes to existing authentication functionality.

### 1. Registration Flow
- When a user registers, create their account with `emailVerified = false`.
- Generate a cryptographically secure random verification token using Node.js `crypto`.
- Hash the token using SHA-256 before storing it in the database.
- Store the token hash, user ID, expiration timestamp, creation timestamp, and token usage status.
- Set the token expiration to 30 minutes.
- Send an email containing a verification link to the registered email address.
- Do not create an authenticated session until the user's email has been verified.

### 2. Email Verification
- Create a frontend verification page that receives the token through a URL query parameter.
- Display a confirmation button rather than automatically consuming the token when the page loads. This prevents automated email security scanners from accidentally verifying the account.
- When the user clicks the confirmation button, send a POST request to the backend with the verification token.
- The backend must hash the received token and compare it against the stored token hash.
- Validate that the token exists, has not expired, and has not already been used.
- If valid, mark the user's `emailVerified` field as `true` and mark the token as used.
- Perform token consumption and user verification within a database transaction to prevent concurrent requests from consuming the same token.
- Return appropriate success and error responses.

### 3. Resend Verification Email
Implement an endpoint to resend verification emails.

Requirements:
- Allow users to request another verification email.
- Invalidate previous unused verification tokens when generating a new one.
- Generate a new secure token and send a new verification link.
- Apply rate limiting to prevent email abuse.
- Do not generate new tokens for accounts that are already verified.
- Return appropriate responses without unnecessarily exposing whether an email address is registered.

### 4. Login Integration
- Prevent users with unverified email addresses from logging in.
- Check `emailVerified` before creating an authenticated session.
- Return a meaningful error message asking the user to verify their email.
- Preserve the existing session-based authentication implementation.

### 5. Database Design
Add an `emailVerified` field to the existing users entity, defaulting to `false`.

Create a separate email verification token entity/table containing:
- `id`
- `user_id`
- `token_hash`
- `expires_at`
- `used_at`
- `created_at`

Add appropriate foreign keys, indexes, and constraints. Ensure database migrations are included rather than relying on automatic schema synchronization.

### 6. Email Service
- Use the existing email infrastructure if available.
- Otherwise, implement a reusable MailService using an appropriate email provider or Nodemailer.
- Keep email delivery logic separate from authentication and verification logic.
- Store frontend URLs and email configuration in environment variables.
- Never hardcode credentials, secrets, or frontend URLs.
- Use a clean and professional verification email template.

### 7. API Endpoints

Implement the following endpoints, adapting their naming to existing project conventions:

- `POST /auth/register`
- `POST /auth/verify-email`
- `POST /auth/resend-verification`

Ensure appropriate DTO validation, error handling, and response formats.

### 8. Security Requirements
- Never store the original verification token in the database.
- Never log verification tokens or complete verification URLs.
- Use cryptographically secure random token generation.
- Make verification tokens single-use.
- Enforce token expiration.
- Rate-limit verification and resend requests.
- Use database transactions for verification.
- Validate all incoming data.
- Avoid leaking sensitive account information.
- Ensure verification links use HTTPS in production.

### 9. Frontend Requirements
- Implement a verification landing page.
- Extract the token from the URL query parameter.
- Display a confirmation button.
- Show loading, success, expired-token, invalid-token, and error states.
- Provide an option to request a new verification email when appropriate.
- Integrate the page with the existing frontend routing and UI conventions.

### 10. Implementation Instructions
1. First inspect the existing codebase and understand the current registration and login implementations.
2. Identify which existing files and modules need modification.
3. Propose the implementation structure before making changes.
4. Implement the backend, database migration, email service, and frontend integration.
5. Reuse existing services, repositories, configuration, and response utilities wherever possible.
6. Do not introduce unnecessary dependencies.
7. Ensure existing login, registration, and session management functionality remains compatible.
8. Run relevant tests and resolve any errors.

At the end, provide a summary of the files created or modified, database migration instructions, required environment variables, and instructions for testing the complete registration and email verification flow.