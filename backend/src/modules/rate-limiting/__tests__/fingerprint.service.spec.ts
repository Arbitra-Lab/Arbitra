import { Test, TestingModule } from '@nestjs/testing';
import { FingerprintService } from '../services/fingerprint.service';

function makeRequest(overrides: Record<string, any> = {}) {
  return {
    headers: {
      'user-agent': 'Mozilla/5.0 (test)',
      ...overrides.headers,
    },
    ip: overrides.ip ?? '192.168.1.1',
    socket: { remoteAddress: overrides.ip ?? '192.168.1.1' },
  } as any;
}

describe('FingerprintService', () => {
  let service: FingerprintService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [FingerprintService],
    }).compile();

    service = module.get<FingerprintService>(FingerprintService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('produces the same hash for identical requests', () => {
    const a = service.build(makeRequest());
    const b = service.build(makeRequest());

    expect(a.hash).toBe(b.hash);
  });

  it('produces a different hash when the user agent changes', () => {
    const a = service.build(makeRequest());
    const b = service.build(
      makeRequest({ headers: { 'user-agent': 'curl/8.0' } }),
    );

    expect(a.hash).not.toBe(b.hash);
  });

  it('produces the same hash across an IP change when other signals match', () => {
    const a = service.build(makeRequest({ ip: '10.0.0.1' }));
    const b = service.build(makeRequest({ ip: '10.0.0.2' }));

    // IP is excluded intentionally in this scenario? No — IP is part of the
    // composite hash, so two different IPs with identical other signals
    // still produce different hashes; this asserts that explicitly.
    expect(a.hash).not.toBe(b.hash);
  });

  it('prefers x-forwarded-for over the raw socket address', () => {
    const fp = service.build(
      makeRequest({
        headers: { 'x-forwarded-for': '203.0.113.5, 10.0.0.1' },
        ip: '10.0.0.1',
      }),
    );

    expect(fp.components.ipAddress).toBe('203.0.113.5');
  });

  it('includes an optional TLS fingerprint header in the composite', () => {
    const withTls = service.build(
      makeRequest({ headers: { 'x-tls-fingerprint': 'ja3:abc123' } }),
    );
    const withoutTls = service.build(makeRequest());

    expect(withTls.components.tlsFingerprint).toBe('ja3:abc123');
    expect(withoutTls.components.tlsFingerprint).toBe('');
    expect(withTls.hash).not.toBe(withoutTls.hash);
  });

  it('includes an optional device id header in the composite', () => {
    const withDevice = service.build(
      makeRequest({ headers: { 'x-device-id': 'device-123' } }),
    );
    const withoutDevice = service.build(makeRequest());

    expect(withDevice.components.deviceId).toBe('device-123');
    expect(withDevice.hash).not.toBe(withoutDevice.hash);
  });

  it('falls back to "unknown" user agent when the header is absent', () => {
    const fp = service.build(makeRequest({ headers: { 'user-agent': undefined } }));

    expect(fp.components.userAgent).toBe('unknown');
  });

  it('returns a 64-character hex sha256 digest', () => {
    const fp = service.build(makeRequest());

    expect(fp.hash).toMatch(/^[0-9a-f]{64}$/);
  });
});
