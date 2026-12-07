import { Reflector } from '@nestjs/core';
import type { RoleName } from '../../database/entities/role.entity.js';

//? Creating custom Decorator to specify required roles for a route handler.
//? Accepts one or more role names and attaches them as metadata to the route handler.
export const Roles = Reflector.createDecorator<readonly [RoleName, ...RoleName[]]>();



//! your custom @Roles() decorator is for declaring the roles a route requires, so RolesGuard can read that metadata and decide whether to allow access.