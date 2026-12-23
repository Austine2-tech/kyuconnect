import test from 'node:test';
import assert from 'node:assert/strict';
import { splitLinks } from './links.js';

const hrefs = (text) => splitLinks(text).filter((part) => part.href).map((part) => part.href);

test('links web addresses, emails and phone numbers', () => {
  assert.deepEqual(hrefs('See https://kyu.ac.ke/a?b=1. Or www.example.com!'), ['https://kyu.ac.ke/a?b=1', 'https://www.example.com']);
  assert.deepEqual(hrefs('Mail jane.doe@students.kyu.ac.ke now'), ['mailto:jane.doe@students.kyu.ac.ke']);
  assert.deepEqual(hrefs('Call 0712 345 678 or +254 712-345-678, shop at duka.co.ke/x'), ['tel:0712345678', 'tel:+254712345678', 'https://duka.co.ke/x']);
});

test('leaves prices, codes and scripts alone', () => {
  assert.deepEqual(hrefs('KES 18,000 code TLM4X9ABCD e.g. version 2.5.1 javascript:alert(1)'), []);
  assert.equal(splitLinks('a 0712345678 b').map((part) => part.text).join(''), 'a 0712345678 b');
});
