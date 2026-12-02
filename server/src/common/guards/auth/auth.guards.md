> AuthGuard → Checks whether the user is authenticated.

# auth.guard.ts :
   * Class: A class is a blueprint for creating objects. It defines fields to store data, methods to perform operations, and constructors to initialize objects. 
   * Interface: An interface defines a contract that implementing classes must follow. It specifies behavior without maintaining individual object state.

  - import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
    * CanActivate       :-  An interface that tells NestJS this class is a Guard.
    * ExecutionContext  :-  Provides information about the current request, response, handler (route handler or controller method where api is created), and controller.
    * Injectable        :-  Makes the class available for NestJS dependency injection.
    * Request           :-  Express request type, used for TypeScript type checking. ( Request is typescript interface or type)
    * AuthService       :-  Your service containing authentication logic.


  - @Injectable()
    export class AuthGuard implements CanActivate {
        constructor(private readonly auth: AuthService) {}

        async canActivate(context: ExecutionContext): Promise<boolean> {
            const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
            req.user = await this.auth.requireUser(req);
            return true;
        }
    }

    1. What is CanActivate?
       It requires your class to implement a method called canActivate().

      That method must return: (canActivate() method inside AuthGuard class)
        - true → Allow the request (authorized).
        - false → Deny the request (unauthorized).
        - Throw an exception → Stop the request and return an error.

    2. AuthenticatedRequest interface
        - "
        export interface AuthenticatedRequest extends Request {
            user: Awaited<ReturnType<AuthService['requireUser']>>;
         }
       "
        - Express already provides a "Request" interface.
            By extending it, we're saying:
            "Our request has everything a normal Express request has, plus some additional properties."
            "Normal Request interface allows:
                req.body
                req.params
                req.query
                req.headers
                req.cookies
                req.get()
            "
        - user: Awaited<ReturnType<AuthService['requireUser']>> => tells TypeScript that the request has a user property.
            * AuthService['requireUser'] :- This retrieves the type of the "requireUser method" from AuthService.
            * ReturnType :- Gets the return type of that method.
            * requireUser() returns Promise<AuthUser>. In this project, that is:
                Promise<{
                    id: number;
                    public_id: string;
                    username: string;
                    email: string;
                    role_id: number;
                    role: 'user' | 'admin' | 'superadmin';
                }>
            * Awaited  :- Removes the Promise wrapper and extracts the actual returned data type.
                The result is equivalent to:
                {
                    id: number;
                    public_id: string;
                    username: string;
                    email: string;
                    role_id: number;
                    role: 'user' | 'admin' | 'superadmin';
                }

        - What is actually stored in req.user?
            SessionService.validate() builds this object from the user associated
            with the valid session. Example values below are illustrative:

            ```ts
            req.user = {
                id: 12,
                public_id: 'fa4bfddd-df31-4b52-aab3-bc3800952d4d',
                username: 'exampleuser',
                email: 'example@example.com',
                role_id: 1,
                role: 'user',
            };
            ```

            * id: Internal database user ID, used for ownership checks.
            * public_id: The user's public UUID, not a report UUID.
            * username and email: The authenticated account's values.
            * role_id: Internal foreign key to the roles table.
            * role: The role name, not the complete RoleEntity object.
            * Password hashes, salts and session tokens are not included.
            * req.user is attached to this request only; it is not automatically
              sent to the client or shared between different users' requests.
            * The interface provides compile-time types. The assignment inside
              canActivate() creates the actual runtime property.
            * requireUser() throws HTTP 401 instead of returning null, so req.user
              is non-null after the guard succeeds. Database/infrastructure
              failures propagate as errors rather than being treated as logout.

    3. Injectable decorator
         - @Injectable() tells NestJS that this class can participate in dependency injection.
    
    4. Constructor - (Private methods cannot be used inside other class as dependencies)
        - This is NestJS dependency injection.
        - Now you can access authentication methods using :- this.auth.requireUser()
        - "requireUser" is a method inside "AuthService" class

    5. canActivate()
        - This is where the actual authentication happens.
            " 
                async canActivate(context: ExecutionContext): Promise<boolean> {
                    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
                    req.user = await this.auth.requireUser(req);
                    return true;
                }
            "
        - NestJS automatically calls this method whenever the Guard is executed.
            * (context: ExecutionContext) :-  Contains information about the current request.
            * Promise<boolean>: The method asynchronously returns either true or false.

        - Steps:
            1. Get the HTTP request
                "const req = context.switchToHttp().getRequest<AuthenticatedRequest>();"
                * NestJS supports different execution contexts, such as:
                    - HTTP requests
                    - WebSockets
                    - Microservices
                * context.switchToHttp() = This tells NestJS that we want to work with an HTTP request.
                * getRequest<AuthenticatedRequest>() = Retrieves the actual Express request object.
                    - The generic type tells TypeScript that this request has our additional user property.
                    - This generic doesn't modify the actual request. It only provides TypeScript type information.

            2. Authenticate the request (requireUser is a method from auth.service.ts's AuthService class)
                "req.user = await this.auth.requireUser(req);"
                * This is the main authentication operation.
                * It passes the incoming request to your requireUser() method.
                * return true; allows the authenticated request to continue.
                * Authentication identifies the user; it does not automatically
                  authorize access to every report. ReportsService separately
                  checks report ownership using req.user.id.



## Authentication Flow (NestJS Guard)

    Client sends HTTP request
            |
            | Session cookie included
            |
            v
    AuthGuard.canActivate()
            |
            | Extracts Express request
            |
            v
    AuthService.requireUser(req)
            |
            | Validates session and retrieves user
            |
            +---------------------------+
            |                           |
            v                           v
    Authenticated              Unauthenticated
            |                           |
            v                           v
    Assign user to req.user     Throw UnauthorizedException
            |                           |
            v                           v
    Return true                   Return HTTP 401
            |
            v
    Controller executes

## Role-based access

Use `AuthGuard` first to validate the session, followed by `RolesGuard` to check
the authenticated user's role. Modules using these guards should import `AuthModule`.

```ts
import { Controller, Get, UseGuards } from '@nestjs/common';
import { AuthGuard } from './auth/guards/auth/auth.guard.js';
import { RolesGuard } from './auth/guards/roles/roles.guard.js';
import { Roles } from './auth/guards/roles/roles.decorator.js';

@Controller('admin')
@UseGuards(AuthGuard, RolesGuard)
@Roles(['admin', 'superadmin'])
export class AdminController {
    @Get('dashboard')
    dashboard() {
        return { message: 'Admin dashboard' };
    }

    @Get('settings')
    @Roles(['superadmin'])
    settings() {
        return { message: 'Superadmin settings' };
    }
}
```

Adjust the import paths for the controller's location.

- `@Roles()` accepts a non-empty array of allowed role names: `user`, `admin`, or
  `superadmin`. These are checked against the server-populated `req.user.role`,
  never a role submitted by the client.
- Method-level roles override controller-level roles; they are not merged.
- Roles are explicit: `superadmin` does not automatically inherit `admin` access.
  Include both when both should be allowed.
- A missing or invalid session returns HTTP 401. An authenticated user with a
  disallowed role receives HTTP 403.
- Without role metadata, `RolesGuard` adds no restriction. Keep `AuthGuard` for
  routes that require a session.
- Adding `@Roles()` alone does not enforce anything: apply both guards.
- Existing report ownership checks remain necessary and unchanged.
