import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service.js';
import { PasswordResetService } from './password-reset.service.js';
import { EmailVerificationService } from './email-verification.service.js';
import {
  EmailPipe,
  LoginPipe,
  OtpPipe,
  RegistrationPipe,
  ResetPasswordPipe,
  VerificationTokenPipe,
} from '../common/pipes/auth.pipes.js';
import type {
  Credentials,
  EmailInput,
  OtpInput,
  Registration,
  ResetInput,
  VerificationInput,
} from '../common/pipes/auth.pipes.js';
import { AuthGuard } from '../common/guards/auth/auth.guard.js';
import { RolesGuard } from '../common/guards/roles/roles.guard.js';
import { Roles } from '../common/decorators/roles.decorator.js';

@Controller('api/auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly passwordReset: PasswordResetService,
    private readonly emailVerification: EmailVerificationService,
  ) {}

  //? When user request for their own profile information: Retrieve from redis if stored, (updating profile also update redis cache)
  //? When user request for profile with valid session_token: Retrieve from redis cache if available and fallback to database if not found
  //! Login itself doesn’t populate the session cache. It stores the token hash in PostgreSQL and sends the raw token in an HTTP-only cookie.
  //! On the first subsequent authenticated request, findSessionUser checks Redis, validates against PostgreSQL on a miss, then caches the user information under the token hash. Subsequent requests can use Redis.
  @Get('me')                      //* It checks if the user has valid session if not sends "null" instead of 403
  async me(@Req() req: Request) {
    const user = await this.auth.current(req); //* req contains the HTTPonly cookie with the authentication token
    return {
      id: user?.public_id ?? null,      //* send public_id as id
      username: user?.username ?? null, //* client uses username for display purposes
      email: user?.email ?? null,
    };
  }


  /*
  ? @Res({ passthrough: true }):- It lets you use native Express response features while retaining NestJS's automatic response handling.
  ? @Res({ passthrough: true }):- allows NestJS to automatically send the response based on the return value, while still giving access to the response object for setting headers or cookies if needed.
    (by default, NestJS automatically sends the response based on the return value)  
        * getUser() { return { id:1, name: "John Doe" }}
          * Success Response:
            {
              "id": 1,
              "name": "John Doe"
            }
          * Error Response:
            {
              "message": "User not found",
              "error": "Not Found",
              "statusCode": 404
            }
        
        * preferred response format for both success and error cases.
            * Success Response:
              {
                "success": true
                "message": "Operation successful"
                "data": {
                }
              }
            * Error Response:
              {
                "success": false,
                "message": "Operation failed",
                "statusCode": 400
              }
  */

  //? If user is Register and verified, and try to register again : says "user already registered"
  //? If user is not registered : create a new unverified user record and send verification email
  //? If user is registered but not verified and tries to register again, request email verification instead.
  @Post('register') //* status 201 after successful registration ( saves users record (unverified) )
  register(
    @Body(RegistrationPipe) body: Registration,
    @Res({ passthrough: true }) res: Response,
  ) {
    //* Pipes validate and transform registration input.
    return this.withRetryAfter(() => this.auth.register(body), res);
    // return res.status(201).json(result);       //* if we didn't use @Res({ passthrough: true }) we need to send response like this
  }

  //? email verification_token are stored in db table for verifying user token is valid
  @Post('verify-email') //*  the verification token expires after 30 minutes
  @HttpCode(200) //* If verification was missed, an unverified user can request a new email.
  verifyEmail(@Body(VerificationTokenPipe) body: VerificationInput) {
    //* This route is not using @Res() at all. and for handeling responses, NestJS will automatically use standart response handling and send the response based on the return value.
    return this.emailVerification.verify(body);
  }

  @Post('resend-verification')
  @HttpCode(200)
  resendVerification(
    @Body(EmailPipe) body: EmailInput,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.withRetryAfter(() => this.emailVerification.resend(body), res);
  }

  @Post('login')
  login(
    @Body(LoginPipe) body: Credentials,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.withRetryAfter(() => this.auth.login(body, res), res);
  }

  @Post('logout')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(['user','admin','superadmin'])
  @HttpCode(200)
  logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.auth.logout(req, res);
  }

  @Post('logout/admin')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(['admin', 'superadmin'])
  @HttpCode(200)
  adminLogout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.auth.logout(req, res, 'admin');
  }

  @Post('forgetPassword')
  @HttpCode(200)
  forgetPassword(@Body(EmailPipe) body: EmailInput) {
    return this.passwordReset.requestOTP(body);
  }

  @Post('resendOTP')
  @HttpCode(200)
  resendOTP(@Body(EmailPipe) body: EmailInput) {
    return this.passwordReset.requestOTP(body);
  }

  /*
   ? @Res() - NestJS won't automatically send the response based on your return value. You must manually use methods such as:
      - res.send(), res.json(), res.status(), res.setHeader(), etc.
   ? With @Res({ passthrough: true }) - NestJS will automatically send the response based on your return value, but you can still use the response object to set headers or cookies if needed.
   */
  @Post('verifyOTP')
  @HttpCode(200)
  async verifyOTP(
    @Body(OtpPipe) body: OtpInput, //* body -> receives pipes output   |||   OtpInput -> the output contains email and otp.
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.withRetryAfter(() => this.passwordReset.verify(body), res);
  }

  @Post('resetPassword')
  @HttpCode(200)
  async resetPassword(
    @Body(ResetPasswordPipe) body: ResetInput,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.passwordReset.reset(body);
    res.clearCookie('damage_assessment_session', { path: '/' });
    return result;
  }

  /*
   ? when a wrapped action throws a 429 containing retryAfterSeconds, it sets the Retry-After header and rethrows the error.
      * On the client:
          Api.ts reads retryAfterSeconds from the response body, falling back to the header.
          AuthModal.tsx starts a countdown, displays it, and temporarily disables submission.
      The server still enforces the limit independently of the client countdown.
   */

  private async withRetryAfter<T>(
    action: () => Promise<T>,
    res: Response,
  ): Promise<T> {
    try {
      return await action();
    } catch (error) {
      if (error instanceof HttpException && error.getStatus() === 429) {
        const response = error.getResponse();
        if (
          typeof response === 'object' &&
          'retryAfterSeconds' in response &&
          typeof response.retryAfterSeconds === 'number'
        ) {
          res.setHeader('Retry-After', response.retryAfterSeconds); //* Only display timer so user cannot abuse verification mail requests
        }
      }
      throw error;
    }
  }

  //? Admin login endpoint
  @Post('login/admin')
  @HttpCode(200)
  async adminLogin(
    @Body(LoginPipe) body: Credentials,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.withRetryAfter(() => this.auth.adminLogin(body, res), res);
  }

  //? Verify Token
  @Post('verify/user')
  @UseGuards(AuthGuard)
  @HttpCode(200)
  async verifyUserToken(
    @Res({ passthrough: true }) res: Response,
  ) {
    return { valid: true };
  }

  //? Verify admin token
  @Post('verify/admin')
  @UseGuards(AuthGuard,RolesGuard)
  @Roles(['admin', 'superadmin'])
  @HttpCode(200)
  async verifyAdminToken(
    @Res({ passthrough: true }) res: Response,
  ) {
    return { valid: true };
  }
}
