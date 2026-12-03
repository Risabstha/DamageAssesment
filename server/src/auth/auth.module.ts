import { Module } from '@nestjs/common';
import type { MiddlewareConsumer, NestModule  } from '@nestjs/common';
import { RequestMethod } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { AuthGuard } from '../common/guards/auth/auth.guard.js';
import { RolesGuard } from '../common/guards/roles/roles.guard.js';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserEntity } from '../database/entities/user.entity.js';
import { SessionEntity } from '../database/entities/session.entity.js';
import { AuthRepository } from './auth.repository.js';
import { AUTH_CONFIG, authConfig } from '../config/auth.config.js';
import { SessionService } from './session.service.js';
import { SessionCleanupService } from './session-cleanup.service.js';
import { PasswordService } from './password.service.js';
import { PASSWORD_RESET_CONFIG, passwordResetConfig } from './password-reset.config.js';
import { PasswordResetService } from './password-reset.service.js';
import { PasswordResetStore } from './password-reset.store.js';
import {
    PasswordResetMailService, PASSWORD_RESET_MAIL_TRANSPORT, passwordResetTransport,
} from './password-reset-mail.service.js';
import { RateLimitMiddleware, RateLimitService } from '../common/middleware/rateLimit.middleware.js';
import { EmailVerificationRepository } from './email-verification.repository.js';
import { EmailVerificationService } from './email-verification.service.js';
import { EmailVerificationMailService } from './email-verification-mail.service.js';

@Module({
    imports: [TypeOrmModule.forFeature([UserEntity, SessionEntity])],
    controllers: [AuthController],
    providers: [
        AuthService, AuthGuard, RolesGuard, AuthRepository, SessionService, SessionCleanupService,
        PasswordService, PasswordResetService, PasswordResetStore, PasswordResetMailService,
        EmailVerificationRepository, EmailVerificationService, EmailVerificationMailService,
        RateLimitMiddleware, RateLimitService,
        { provide: AUTH_CONFIG, useFactory: () => authConfig(process.env) },
        { provide: PASSWORD_RESET_CONFIG, useFactory: () => passwordResetConfig(process.env) },
        {
            provide: PASSWORD_RESET_MAIL_TRANSPORT,
            useFactory: passwordResetTransport,
            inject: [PASSWORD_RESET_CONFIG],
        },
    ],
    exports: [AuthService, AuthGuard, RolesGuard, SessionService, RateLimitService],
})

//? Request received by AuthModel will reach RateLimitMiddleware first before hitting the AuthController routes.
export class AuthModule implements NestModule {
    configure(consumer: MiddlewareConsumer): void {
        // consumer.apply(RateLimitMiddleware).forRoutes(AuthController);           //* all routes reach middleware
        consumer
      .apply(RateLimitMiddleware)
      .forRoutes(
        { path: '*', method: RequestMethod.POST },                                  //* POST, PUT, PATCH routes reach middleware and Define which endpoint are allowed to use ratelimit on rateLimit.middleware.ts 
        { path: '*', method: RequestMethod.PUT },
        { path: '*', method: RequestMethod.PATCH },
      );
    }
}
 