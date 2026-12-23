import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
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
      amount: 100,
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
      amount: 100,
      status: 'COMPLETED',
      mpesaReceipt: 'QWERTY123',
    },
  }));
  const signature = crypto.createHmac('sha256', 'test-secret').update(body).digest('hex');

  assert.deepEqual(await service.handleCallback(body, signature), { received: true });
  assert.equal(rpcArguments.p_amount_kes, 100);
  assert.equal(rpcArguments.p_mpesa_receipt, 'QWERTY123');
});

const ENTITY = '11111111-1111-4111-8111-111111111111';
const config = { apiKey: 'k', webhookSecret: 's', callbackUrl: 'https://example.test/cb' };

function query(result) {
  const chain = new Proxy({}, {
    get(_target, name) {
      if (name === 'then') return (resolve) => resolve(result);
      if (name === 'maybeSingle' || name === 'single') return async () => result;
      return () => chain;
    },
  });
  return chain;
}

test('refuses to prompt when the database says nothing is due', async () => {
  const service = createPaylorPaymentsService({
    ...config,
    supabaseAdmin: {
      from: () => query({ data: null, error: null }),
      rpc: async () => ({ data: null, error: { code: '22023', message: 'This payment is no longer due.' } }),
    },
  });
  await assert.rejects(
    service.startPayment('user', { purpose: 'order', entityId: ENTITY, phone: '0712345678' }),
    (error) => error.status === 409 && /no longer due/.test(error.message)
  );
});

test('rejects retired payment types', async () => {
  const service = createPaylorPaymentsService({ ...config, supabaseAdmin: {} });
  await assert.rejects(
    service.startPayment('user', { purpose: 'event_entry', entityId: ENTITY, phone: '0712345678' }),
    (error) => error.status === 400
  );
});

test('a recent pending prompt is returned instead of sending a second one', async () => {
  const pending = { reference: 'KYU-X', amount_kes: 100, status: 'pending', created_at: new Date().toISOString() };
  const service = createPaylorPaymentsService({
    ...config,
    supabaseAdmin: { from: () => query({ data: pending, error: null }) },
  });
  const result = await service.startPayment('user', { purpose: 'order', entityId: ENTITY, phone: '0712345678' });
  assert.equal(result.reference, 'KYU-X');
  assert.equal(result.status, 'pending');
});

test('records a signed till payment that no prompt started', async () => {
  let recorded;
  const supabaseAdmin = { rpc: async (name, args) => { recorded = { name, args }; return { error: null }; } };
  const service = createPaylorPaymentsService({ supabaseAdmin, webhookSecret: 'secret' });
  const body = Buffer.from(JSON.stringify({
    event: 'payment.success',
    transaction: { id: 't1', reference: 'TILL-1', amount: 100, status: 'COMPLETED', mpesaReceipt: 'TLM4X9ABCD' },
  }));
  const signature = crypto.createHmac('sha256', 'secret').update(body).digest('hex');

  assert.deepEqual(await service.handleCallback(body, signature), { received: true });
  assert.deepEqual(recorded, { name: 'service_record_receipt', args: { p_code: 'TLM4X9ABCD', p_amount_kes: 100 } });
});
