import { describe, expect, it } from 'vitest';
import { buildCoupangWingHmacAuthorization } from '../server/src/adapters/coupangWingApi.js';

describe('Coupang Wing Open API HMAC-SHA256 signer', () => {
  it('formats CEA HmacSHA256 Authorization header deterministically', () => {
    const fixedDate = new Date('2026-11-28T08:40:00Z');
    const header = buildCoupangWingHmacAuthorization({
      method: 'GET',
      path: '/v2/providers/marketplace_openapi/apis/api/v2/vendor/shipping-place/outbound',
      query: 'pageNum=1&pageSize=20',
      accessKey: 'test-access-key',
      secretKey: 'test-secret-key',
      now: fixedDate,
    });

    expect(header).toContain('CEA algorithm=HmacSHA256');
    expect(header).toContain('access-key=test-access-key');
    expect(header).toContain('signed-date=261128T084000Z');
    expect(header).toMatch(/signature=[0-9a-f]{64}$/);
  });
});
