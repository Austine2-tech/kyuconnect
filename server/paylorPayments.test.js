import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  calculateMarketplaceEscrowFee,
  createPaylorPaymentsService,
  normalizeKenyanPhone,
} from './paylorPayments.js';

test('normalizes Kenyan mobile numbers for the STK Push API', () => {
  assert.equal(normalizeKenyanPhone('0712 345 678'), '254712345678');
  assert.equal(normalizeKenyanPhone('+254112345678'), '254112345678');
  assert.equal(normalizeKenyanPhone('254712-345-678'), '254712345678');
});

test('rejects invalid Kenyan mobile numbers', () => {
  assert.throws(() => normalizeKenyanPhone('071234567'), /valid Kenyan mobile number/);
  assert.throws(() => normalizeKenyanPhone('0212345678'), /valid Kenyan mobile number/);
});

test('rounds Marketplace escrow fees to whole KES with a one-shilling minimum', () => {
  assert.equal(calculateMarketplaceEscrowFee(1000), 100);
  assert.equal(calculateMarketplaceEscrowFee(125.5), 13);
  assert.equal(calculateMarketplaceEscrowFee(1), 1);
});

test('rejects invalid Paylor webhook signatures before touching payment records', async () => {
  let rpcCalled = false;
  const service = createPaylorPaymentsService({
    supabaseAdmin: {
      rpc: async () => {
        rpcCalled = true;
        return { data: true, error: null };
      },
    },
    apiKey: 'test-key',
    webhookSecret: 'test-secret',
    callbackUrl: 'https://example.test/api/payments/paylor-callback',
  });
  const body = Buffer.from(JSON.stringify({
    event: 'payment.success',
    transaction: {
      id: 'provider-transaction',
      reference: `KYU-${'A'.repeat(32)}`,
      amount: 300,
      status: 'COMPLETED',
    },
  }));
  const badSignature = '0'.repeat(64);

  await assert.rejects(
    service.handleCallback(body, badSignature),
    (error) => error.status === 401
  );
  assert.equal(rpcCalled, false);
});

test('accepts a correctly signed Paylor payment confirmation', async () => {
  let rpcArguments;
  const service = createPaylorPaymentsService({
    supabaseAdmin: {
      rpc: async (_name, args) => {
        rpcArguments = args;
        return { data: true, error: null };
      },
    },
    apiKey: 'test-key',
    webhookSecret: 'test-secret',
    callbackUrl: 'https://example.test/api/payments/paylor-callback',
  });
  const body = Buffer.from(JSON.stringify({
    event: 'payment.success',
    transaction: {
      id: 'provider-transaction',
      reference: `KYU-${'A'.repeat(32)}`,
      amount: 300,
      status: 'COMPLETED',
      mpesaReceipt: 'QWERTY123',
    },
  }));
  const signature = crypto.createHmac('sha256', 'test-secret').update(body).digest('hex');

  assert.deepEqual(await service.handleCallback(body, signature), { received: true });
  assert.equal(rpcArguments.p_amount_kes, 300);
  assert.equal(rpcArguments.p_mpesa_receipt, 'QWERTY123');
});
