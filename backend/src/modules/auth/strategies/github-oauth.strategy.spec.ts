import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { Profile } from 'passport-github2';
import { GithubOAuthStrategy } from './github-oauth.strategy';

function makeProfile(overrides: Partial<Profile> = {}): Profile {
  return {
    id: 'github-user-1',
    displayName: 'Jane Doe',
    emails: [{ value: 'jane@example.com' }],
    photos: [{ value: 'https://example.com/avatar.png' }],
    provider: 'github',
    ...overrides,
  } as Profile;
}

describe('GithubOAuthStrategy', () => {
  let strategy: GithubOAuthStrategy;

  async function build(config: Record<string, string> = {}) {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        GithubOAuthStrategy,
        {
          provide: ConfigService,
          useValue: { get: jest.fn((key: string) => config[key]) },
        },
      ],
    }).compile();

    return module.get(GithubOAuthStrategy);
  }

  beforeEach(async () => {
    strategy = await build({
      GITHUB_CLIENT_ID: 'client-id',
      GITHUB_CLIENT_SECRET: 'client-secret',
      GITHUB_CALLBACK_URL: 'http://localhost/auth/github/callback',
    });
  });

  it('should be defined', () => {
    expect(strategy).toBeDefined();
  });

  it('builds an OAuthProfile, splitting displayName into first/last name', async () => {
    const result = await strategy.validate(
      'access-token',
      'refresh-token',
      makeProfile(),
    );

    expect(result).toEqual({
      provider: 'github',
      providerId: 'github-user-1',
      email: 'jane@example.com',
      firstName: 'Jane',
      lastName: 'Doe',
      avatarUrl: 'https://example.com/avatar.png',
    });
  });

  it('handles a single-word display name without a last name', async () => {
    const result = await strategy.validate(
      'access-token',
      'refresh-token',
      makeProfile({ displayName: 'Cher' }),
    );

    expect(result.firstName).toBe('Cher');
    expect(result.lastName).toBeUndefined();
  });

  it('throws when the GitHub profile has no email', async () => {
    await expect(
      strategy.validate(
        'access-token',
        'refresh-token',
        makeProfile({ emails: [] }),
      ),
    ).rejects.toThrow('GitHub profile did not include an email address');
  });

  it('constructs without throwing when client credentials are not configured', async () => {
    await expect(build({})).resolves.toBeDefined();
  });
});
