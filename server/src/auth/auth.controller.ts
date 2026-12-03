import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  Post,
  Req,
  Res,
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

@Controller('api/auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly passwordReset: PasswordResetService,
    private readonly emailVerification: EmailVerificationService,
  ) {}

  @Get('me')
  async me(@Req() req: Request) {
    const user = await this.auth.current(req);
    return {
      public_id: user?.public_id ?? null,
      username: user?.username ?? null,
    };
  }

  @Post('register')                                         //* status 201 after successful registration ( saves users record (unverified) )
  register(@Body(RegistrationPipe) body: Registration) {    //* Pipes are used to validate and transform the incoming request body according to the specified rules for registration.
    return this.auth.register(body);
  } //*

  @Post('verify-email')                                     //*  the verification token expires after 30 minutes
  @HttpCode(200)                                            //* If unverified user needs to verify their email, they will need to register agian (if user misses verification then registering again will say email already exist)(todo: for unverified email system will not throw "user already exists")
  verifyEmail(@Body(VerificationTokenPipe) body: VerificationInput) {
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
  logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.auth.logout(req, res);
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
    @Body(OtpPipe) body: OtpInput,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.withRetryAfter(() => this.passwordReset.verify(body), res);
  }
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
          res.setHeader('Retry-After', response.retryAfterSeconds);
        }
      }
      throw error;
    }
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
}
