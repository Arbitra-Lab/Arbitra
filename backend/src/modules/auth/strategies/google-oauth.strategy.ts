import { Injectable, Logger } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ConfigService } from '@nestjs/config';
import { Strategy, StrategyOptions, Profile } from 'passport-google-oauth20';

export interface OAuthProfile {
  provider: 'google' | 'github';
  providerId: string;
  email: string;
  firstName?: string;
  lastName?: string;
  avatarUrl?: string;
}

/**
 * Google OAuth 2.0 / OpenID Connect login for delegated authentication.
 *
 * Requesting the `profile`/`email` scopes below is what makes Google show
 * its own consent screen to the user before redirecting back here — that
 * screen *is* the OAuth consent flow for a relying party integration like
 * this one; this app does not need (and should not try) to re-implement
 * Google's consent UI itself.
 *
 * When GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET are not configured, the
 * strategy is still registered (Nest requires every provider to construct
 * successfully) but with placeholder credentials, so booting the app in an
 * environment without Google OAuth configured does not crash; any real
 * attempt to use it will simply fail at Google's side with an invalid
 * client error, which the callback route surfaces as a 401.
 */
@Injectable()
export class GoogleOAuthStrategy extends PassportStrategy(Strategy, 'google') {
  private readonly logger = new Logger(GoogleOAuthStrategy.name);

  constructor(configService: ConfigService) {
    const options: StrategyOptions = {
      clientID:
        configService.get<string>('GOOGLE_CLIENT_ID') || 'not-configured',
      clientSecret:
        configService.get<string>('GOOGLE_CLIENT_SECRET') || 'not-configured',
      callbackURL:
        configService.get<string>('GOOGLE_CALLBACK_URL') ||
        '/auth/google/callback',
      scope: ['email', 'profile'],
    };
    super(options);

    if (options.clientID === 'not-configured') {
      this.logger.warn(
        'GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET not set — Google OAuth login is registered but non-functional',
      );
    }
  }

  async validate(
    _accessToken: string,
    _refreshToken: string,
    profile: Profile,
  ): Promise<OAuthProfile> {
    const email = profile.emails?.[0]?.value;
    if (!email) {
      throw new Error('Google profile did not include an email address');
    }

    return {
      provider: 'google',
      providerId: profile.id,
      email,
      firstName: profile.name?.givenName,
      lastName: profile.name?.familyName,
      avatarUrl: profile.photos?.[0]?.value,
    };
  }
}
