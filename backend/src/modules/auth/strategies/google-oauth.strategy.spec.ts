import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { Profile } from 'passport-google-oauth20';
import { GoogleOAuthStrategy } from './google-oauth.strategy';

function makeProfile(overrides: Partial<Profile> = {}): Profile {
  return {
    id: 'google-user-1',
    displayName: 'Jane Doe',
    name: { givenName: 'Jane', familyName: 'Doe' },
    emails: [{ value: 'jane@example.com', verified: 'true' }],
    photos: [{ value: 'https://example.com/avatar.png' }],
    provider: 'google',
    ...overrides,
  } as Profile;
}

describe('GoogleOAuthStrategy', () => {
  let strategy: GoogleOAuthStrategy;

  async function build(config: Record<string, string> = {}) {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        GoogleOAuthStrategy,
        {
          provide: ConfigService,
          useValue: { get: jest.fn((key: string) => config[key]) },
        },
      ],
    }).compile();

    return module.get(GoogleOAuthStrategy);
  }

  beforeEach(async () => {
    strategy = await build({
      GOOGLE_CLIENT_ID: 'client-id',
      GOOGLE_CLIENT_SECRET: 'client-secret',
      GOOGLE_CALLBACK_URL: 'http://localhost/auth/google/callback',
    });
  });

  it('should be defined', () => {
    expect(strategy).toBeDefined();
  });

  it('builds an OAuthProfile from a Google profile with an email', async () => {
    const result = await strategy.validate(
      'access-token',
      'refresh-token',
      makeProfile(),
    );

    expect(result).toEqual({
      provider: 'google',
      providerId: 'google-user-1',
      email: 'jane@example.com',
      firstName: 'Jane',
      lastName: 'Doe',
      avatarUrl: 'https://example.com/avatar.png',
    });
  });

  it('throws when the Google profile has no email', async () => {
    await expect(
      strategy.validate(
        'access-token',
        'refresh-token',
        makeProfile({ emails: [] }),
      ),
    ).rejects.toThrow('Google profile did not include an email address');
  });

  it('constructs without throwing when client credentials are not configured', async () => {
    await expect(build({})).resolves.toBeDefined();
  });
});
