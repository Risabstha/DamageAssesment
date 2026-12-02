> RolesGuard → Checks whether the authenticated user has permission to access a particular resource.

# roles.guards.ts

    (@roles[""] -> it attach metadata to the controller)

1. Imports
   - ForbiddenException :- Returns HTTP 403 status when the user lacks permission
   - UnauthorizedException :- Returns HTTP 401 when the user isn't authenticated (AuthGuard does this: it is a safety net on RolesGuard)
   - CanActivate :- Interface required for Guards. An interface that tells NestJS this class is a Guard.
   - ExecutionContext :- Provides access to the current request and route. Provides information about the current request, response, handler, and controller
   - Reflector :- Reads metadata attached to controllers and routes, ( it attach the roles @roles(["admin", "superadmin"]))
   - AuthenticatedRequest :- Request interface/type containing the authenticated user ( imported from roles.guard.ts )
   - Roles :- Your custom decorator for defining allowed roles

2. Injectable and constructor
   "
    @Injectable()
    export class RolesGuard implements CanActivate {
        constructor(private readonly reflector: Reflector) {}
        ....
    }
   "
   - What is Reflector?
     Reflector is a NestJS utility that allows you to retrieve metadata attached to classes and methods.

        For example:
            @Roles(['admin'])
            @Get('dashboard')
            getDashboard() {}
       * The @Roles() decorator attaches metadata to the getDashboard() method.
       * Your RolesGuard uses Reflector to retrieve that metadata.
3. canActivate()
    "canActivate(context: ExecutionContext): boolean {...}"

    - NestJS automatically executes this method when the Guard is applied.
    - It returns a synchronous boolean

4. Retrieving the allowed roles
    "
        const roles = this.reflector.getAllAndOverride(Roles, [
        context.getHandler(),
        context.getClass(),
        ]);
    "
    - context.getHandler() = Returns the current route handler (the controller method).
        For example:
            @Get('admin-only')
            @Roles(['admin'])
            adminDashboard() {}
        Here, getHandler() refers to adminDashboard().
              context.getClass() - Returns the controller's class containing that method() - adminDashboard().
    - getAllAndOverride()
        * Retrieves metadata from the supplied targets.
            - It checks the handler first, then the controller class.
            - If both have Roles metadata, the handler's metadata takes priority.

            For example: 
                @Roles(['admin'])
                @Controller('users')
                export class UsersController {
                    @Roles(['superadmin'])
                    @Get('delete')
                    deleteUser() {}             // The deleteUser() route requires superadmin, not admin.
                }

5. if (!roles) return true;                    
    If a route doesn't have a @Roles() decorator, this Guard allows it.

6. Get the HTTP request
    "const req = context.switchToHttp().getRequest<AuthenticatedRequest>();"
       * NestJS supports different execution contexts, such as:
            - HTTP requests
            - WebSockets
            - Microservices
       * context.switchToHttp() = This tells NestJS that we want to work with an HTTP request.
       * getRequest<Partial<AuthenticatedRequest>>() = Retrieves the actual Express request object.
           - Partial makes all properties of a type optional.
           - The generic type tells TypeScript that this request has our additional user property.
           - This generic doesn't modify the actual request. It only provides TypeScript type information.

7. Check whether the user is authenticated
    "
        if (!req.user) {
            throw new UnauthorizedException('Please sign in.');
        }
    "
    - If there is no authenticated user, it throws HTTP 401.

8. Check the user's role
          