import { Body, Controller, Get, HttpCode, HttpException, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service.js';
import { PasswordResetService } from './password-reset.service.js';

@Controller('api/auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly passwordReset: PasswordResetService,
  ) {}

  @Get('me')
  async me(@Req() req: Request) {
    const user = await this.auth.current(req);
    return { public_id: user?.public_id ?? null, username: user?.username ?? null };
  }

  @Post('register')
  register(@Body() body: unknown, @Res({ passthrough: true }) res: Response) { return this.auth.register(body, res); }

  // sends the link on mail for email verification after registration : (add a field "verified - stoes verified or not verified" to the user model and table, and handle verification logic in the service, if user has already received verification link don't send new until it expires)
  // @Post('register/verify')
  // registerVerify(@Body() body: unknown, @Res({ passthrough: true }) res: Response) { return this.auth.registerVerify(body, res); }

  @Post('login')
  login(@Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    return this.withRetryAfter(() => this.auth.login(body, res), res);
  }

  @Post('logout')
  logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) { return this.auth.logout(req, res); }


  @Post('forgetPassword')
  @HttpCode(200)
  forgetPassword(@Body() body: unknown) {
    return this.passwordReset.requestOTP(body);
  }

  @Post('resendOTP')
  @HttpCode(200)
  resendOTP(@Body() body: unknown) {
    return this.passwordReset.requestOTP(body);
  }

  /*
   ? @Res() - NestJS won't automatically send the response based on your return value. You must manually use methods such as:
      - res.send(), res.json(), res.status(), res.setHeader(), etc.
   ? With @Res({ passthrough: true }) - NestJS will automatically send the response based on your return value, but you can still use the response object to set headers or cookies if needed.
   */
  @Post('verifyOTP')
  @HttpCode(200)
  async verifyOTP(@Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    return this.withRetryAfter(() => this.passwordReset.verify(body), res);
  }

  private async withRetryAfter<T>(action: () => Promise<T>, res: Response): Promise<T> {
    try {
      return await action();
    } catch (error) {
      if (error instanceof HttpException && error.getStatus() === 429) {
        const response = error.getResponse();
        if (typeof response === 'object' && 'retryAfterSeconds' in response &&
            typeof response.retryAfterSeconds === 'number') {
          res.setHeader('Retry-After', response.retryAfterSeconds);
        }
      }
      throw error;
    }
  }

  @Post('resetPassword')
  @HttpCode(200)
  async resetPassword(@Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const result = await this.passwordReset.reset(body);
    res.clearCookie('damage_assessment_session', { path: '/' });
    return result;
  }


}
