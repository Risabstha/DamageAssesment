NestJS Guards are primarily responsible for controlling access to APIs. They decide whether a request is allowed to proceed to the controller.
Middleware is used to execute logic on an incoming HTTP request before it reaches the Guards and Controller.

==================================================================
Two separate Guards with different responsibilities:
- AuthGuard    → Checks whether the user is authenticated.
- RolesGuard   → Checks whether the authenticated user has permission to access a particular resource.
==================================================================


1. Middleware vs Guards
    Feature	            |  Middleware	               |     Guard
    --------------------|-----------------------------|---------------------------
  *  Built into NestJS  |	Yes	                     |    Yes
  *  Main purpose	      | Process incoming requests   |	  Allow or deny access
  *  Access to route    | No direct access	         |    Yes
     handler metadata   |                             |
  *  Can access request | Yes	                        |    Yes
  *  Registration	      | MiddlewareConsumer	         |    @UseGuards()
  *  Can apply to	      | Routes	                     |    Methods and controllers



2. When would you use the other components?
   Requirement	                                     |  Component
   -------------------------------------------------|---------------------
   Check whether the user is authenticated	       |  Guard
   Check whether the user is an admin	             |  Guard
   Check whether the uploaded file is a valid image |	 Pipe / File Validator
   Log image upload requests	                      |  Middleware
   Resize or compress the image	                   |  Service or image-processing library
   Transform the API response	                      |  Interceptor




Middleware responsibility	 |  Example
----------------------------|--------------------------------
Logging	                   |  Record which API was called
Request tracking	          |  Generate a unique request ID
Request processing	       |  Add information to the request object
Performance monitoring	    |  Record request start time
Rate limiting	             |  Limit repeated requests
Request preprocessing	    |  Normalize certain request headers or values




Responsibility	            | NestJS component	           | Reason
---------------------------|-------------------------------|-----------------------------
Rate limiting	            | Throttler / Middleware	     | Limits how frequently requests can be made
Debouncing	               | Usually frontend logic	     | Controls how frequently an action is triggered
Data validation	         | Pipes	                       | Validates incoming request data
Authentication	            | Guards	                       | Checks user identity
Role checking	            | Guards	                       | Checks user permissions
Request logging	         | Middleware	                 | Logs incoming requests
File/image validation      | Pipes / File Validators	     | Validates uploaded files
Response transformation	   | Interceptors	                 | Modifies outgoing responses



Pipes:-
Pipes are used to transform and validate incoming data before it reaches your controller handler.
They are part of NestJS's request lifecycle.

There are two main purposes:
1. Validation: Check whether incoming data is valid.
2. Transformation: Convert incoming data into the expected type or format.


NestJS provides several built-in pipes.
Pipe	                |  Purpose
----------------------|-------------------
ValidationPipe	       |  Validates DTOs
ParseIntPipe	       |  Converts string to integer
ParseFloatPipe	       |  Converts string to float
ParseBoolPipe	       |  Converts string to boolean
ParseUUIDPipe	       |  Validates UUID
ParseArrayPipe	       |  Validates/transforms arrays
ParseEnumPipe	       |  Validates enum values
DefaultValuePipe	    |  Provides a default va


