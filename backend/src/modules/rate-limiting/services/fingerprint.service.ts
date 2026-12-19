import { Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import { Request } from 'express';

export interface ClientFingerprintComponents {
  ipAddress: string;
  userAgent: string;
  tlsFingerprint: string;
  deviceId: string;
}

export interface ClientFingerprint {
  /** Stable composite identifier derived from all available signals. */
  hash: string;
  components: ClientFingerprintComponents;
}

/**
 * Builds a composite client fingerprint from IP address, User-Agent, an
 * optional TLS fingerprint (e.g. JA3/JA4, when supplied by an upstream
 * proxy/load balancer via header — this process has no direct access to
 * the raw TLS handshake), and an optional client-supplied device id.
 *
 * Combining these signals makes abuse tracking resilient to a single
 * spoofed IP address: an attacker who rotates IPs but keeps the same
 * browser/device still produces the same fingerprint hash.
 */
@Injectable()
export class FingerprintService {
  private static readonly TLS_FINGERPRINT_HEADER = 'x-tls-fingerprint';
  private static readonly DEVICE_ID_HEADER = 'x-device-id';

  build(request: Request): ClientFingerprint {
    const components: ClientFingerprintComponents = {
      ipAddress: this.extractIp(request),
      userAgent: request.headers['user-agent']?.toString() ?? 'unknown',
      tlsFingerprint:
        request.headers[FingerprintService.TLS_FINGERPRINT_HEADER]?.toString() ??
        '',
      deviceId:
        request.headers[FingerprintService.DEVICE_ID_HEADER]?.toString() ?? '',
    };

    return {
      hash: this.hash(components),
      components,
    };
  }

  private hash(components: ClientFingerprintComponents): string {
    const canonical = [
      components.ipAddress,
      components.userAgent,
      components.tlsFingerprint,
      components.deviceId,
    ].join('|');

    return createHash('sha256').update(canonical).digest('hex');
  }

  private extractIp(request: Request): string {
    return (
      (request.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ||
      request.ip ||
      request.socket?.remoteAddress ||
      'unknown'
    );
  }
}
