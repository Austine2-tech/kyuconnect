import test from 'node:test';
import assert from 'node:assert/strict';
import { parseReceipt, secretMatches } from './receipts.js';

const sms = (message, from = 'MPESA') => ({ from, message });

test('reads a Daraja till confirmation', () => {
  const body = { TransID: 'TLM4X9ABCD', TransAmount: '110.00', BusinessShortCode: '123456' };
  assert.deepEqual(parseReceipt(body, { shortcode: '123456' }), { code: 'TLM4X9ABCD', amount: 110 });
  assert.equal(parseReceipt(body, { shortcode: '999999' }), null);
});

test('reads incoming money SMS from MPESA', () => {
  const till = 'TLM4X9ABCD Confirmed. on 23/12/26 at 9:00 PM Ksh1,100.00 received from JANE DOE. New balance is Ksh5,000.00.';
  const personal = 'TLM4X9ABCE Confirmed.You have received Ksh250.00 from JANE DOE 0700000000.';
  assert.deepEqual(parseReceipt(sms(till)), { code: 'TLM4X9ABCD', amount: 1100 });
  assert.deepEqual(parseReceipt(sms(personal)), { code: 'TLM4X9ABCE', amount: 250 });
});

test('ignores outgoing money and other senders', () => {
  assert.equal(parseReceipt(sms('TLM4X9ABCD Confirmed. Ksh100.00 sent to JANE DOE on 23/12/26.')), null);
  assert.equal(parseReceipt(sms('TLM4X9ABCD Confirmed. You have received Ksh100.00 from X', '+254700000000')), null);
});

test('rejects a short or wrong secret', () => {
  assert.equal(secretMatches('abc', 'abc'), false);
  assert.equal(secretMatches('x'.repeat(32), 'y'.repeat(32)), false);
  assert.equal(secretMatches('x'.repeat(32), 'x'.repeat(32)), true);
});
