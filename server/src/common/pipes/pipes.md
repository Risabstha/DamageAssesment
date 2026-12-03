# Pipes

* PipeTransform: Interface that defines the pipe contract. 
* transform(): Method NestJS calls when the pipe executes.
=> PipeTransform defines what a pipe must implement, and transform() contains what the pipe actually does.

Pipes are responsible for validating and transforming incoming request data before it reaches the controller.

## Responsibilities

- Validate incoming request data.
- Transform data into the required format.
- Reject invalid data by throwing appropriate exceptions, such as `BadRequestException`.
- Ensure controllers receive validated and properly formatted data.

## Guidelines

- Keep only NestJS Pipe classes implementing `PipeTransform` in this directory.
- Keep reusable validation logic in the `validators/` directory.
- Keep general-purpose transformation and normalization functions in the `utils/` directory.
- Import and reuse these functions inside pipe classes instead of duplicating validation logic.
- Keep pipes focused on a specific request or transformation responsibility.

## Example Structure

```text
auth/
├── pipes/
│   ├── registration.pipe.ts          //* One class must be in pipe, It's dependencies must be placed outside of pipes like password.validator
│   └── login.pipe.ts
│
├── validators/
│   └── password.validator.ts        //* registration.pipe uses dependencies like password.validator
│
├── utils/
│   └── normalize-email.util.ts
│
└── auth.module.ts
```

## Example

`RegistrationPipe` validates registration request data and transforms it into the required `Registration` type.

It can delegate specific validation tasks, such as password validation, to reusable functions located in the `validators/` directory.

**Note:** Not every validation function needs to be a NestJS pipe. Use a custom pipe when validation or transformation needs to happen as part of NestJS's request lifecycle.