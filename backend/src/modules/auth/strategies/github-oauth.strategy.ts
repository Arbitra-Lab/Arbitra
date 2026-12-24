import { Injectable, Logger } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ConfigService } from '@nestjs/config';
import { Strategy, StrategyOptions, Profile } from 'passport-github2';
import { OAuthProfile } from './google-oauth.strategy';

/**
 * GitHub OAuth 2.0 login for delegated authentication. See google-oauth.strategy.ts
 * for the rationale behind the "not-configured" placeholder and the consent-flow note
 * (GitHub's own authorization page is this provider's consent screen).
 */
@Injectable()
export class GithubOAuthStrategy extends PassportStrategy(Strategy, 'github') {
  private readonly logger = new Logger(GithubOAuthStrategy.name);

  constructor(configService: ConfigService) {
    const options: StrategyOptions = {
      clientID:
        configService.get<string>('GITHUB_CLIENT_ID') || 'not-configured',
      clientSecret:
        configService.get<string>('GITHUB_CLIENT_SECRET') || 'not-configured',
      callbackURL:
        configService.get<string>('GITHUB_CALLBACK_URL') ||
        '/auth/github/callback',
      scope: ['user:email'],
    };
    super(options);

    if (options.clientID === 'not-configured') {
      this.logger.warn(
        'GITHUB_CLIENT_ID/GITHUB_CLIENT_SECRET not set — GitHub OAuth login is registered but non-functional',
      );
    }
  }

  async validate(
    _accessToken: string,
    _refreshToken: string,
    profile: Profile,
  ): Promise<OAuthProfile> {
    // GitHub's primary profile.emails entry is not guaranteed to be the
    // verified/primary address when the user's email is private; the
    // `user:email` scope is what makes GitHub include it at all.
    const email = profile.emails?.[0]?.value;
    if (!email) {
      throw new Error(
        'GitHub profile did not include an email address — ensure the account has a public or primary email and the user:email scope was granted',
      );
    }

    const [firstName, ...lastNameParts] = (profile.displayName || '').split(
      ' ',
    );

    return {
      provider: 'github',
      providerId: profile.id,
      email,
      firstName: firstName || undefined,
      lastName: lastNameParts.length ? lastNameParts.join(' ') : undefined,
      avatarUrl: profile.photos?.[0]?.value,
    };
  }
}
