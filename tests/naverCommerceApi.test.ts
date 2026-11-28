import bcrypt from 'bcryptjs';
import { describe, expect, it } from 'vitest';
import { buildNaverClientSecretSign } from '../server/src/adapters/naverCommerceApi.js';

describe('Naver Commerce API OAuth2 bcrypt signature', () => {
  it('generates valid Base64-encoded bcrypt hash of clientId_timestamp', () => {
    const salt = bcrypt.genSaltSync(4);
    const clientId = 'testClientId12345';
    const timestamp = 1795851600000;

    const { timestamp: tsOut, clientSecretSign } = buildNaverClientSecretSign({
      clientId,
      clientSecret: salt,
      timestamp,
    });

    expect(tsOut).toBe(timestamp);
    const decoded = Buffer.from(clientSecretSign, 'base64').toString('utf8');
    expect(decoded.startsWith('$2a$04$') || decoded.startsWith('$2b$04$')).toBe(true);
    expect(bcrypt.compareSync(`${clientId}_${timestamp}`, decoded)).toBe(true);
  });
});
