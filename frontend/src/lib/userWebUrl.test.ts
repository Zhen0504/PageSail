import assert from 'node:assert/strict';
import test from 'node:test';

import {
  getUserWebUrlIdentity,
  normalizeUserWebUrlInput,
  UserWebUrlInputError,
} from './userWebUrl';

test('adds https to naked domains and preserves explicit http or https', () => {
  assert.equal(normalizeUserWebUrlInput('example.com'), 'https://example.com/');
  assert.equal(normalizeUserWebUrlInput('www.example.com/path'), 'https://www.example.com/path');
  assert.equal(normalizeUserWebUrlInput('example.com:8443/path'), 'https://example.com:8443/path');
  assert.equal(normalizeUserWebUrlInput('http://example.com/a'), 'http://example.com/a');
  assert.equal(normalizeUserWebUrlInput('https://example.com/a'), 'https://example.com/a');
});

test('rejects unsupported protocols, credentials, localhost and non-public literals', () => {
  const rejected = [
    'file:///tmp/a.txt',
    'javascript:alert(1)',
    'data:text/html,hello',
    'ftp://example.com/file',
    'custom://example.com',
    'https://user:pass@example.com',
    'http://localhost:8000',
    'http://127.0.0.1',
    'http://10.0.0.8',
    'http://169.254.1.2',
    'http://[::1]',
    'http://[fe80::1]',
  ];

  for (const value of rejected) {
    assert.throws(() => normalizeUserWebUrlInput(value), UserWebUrlInputError, value);
  }
});

test('builds a stable identity for implicit https, root slash and default ports', () => {
  const expected = 'https://www.example.com';
  assert.equal(getUserWebUrlIdentity('www.example.com'), expected);
  assert.equal(getUserWebUrlIdentity('https://www.example.com/'), expected);
  assert.equal(getUserWebUrlIdentity('https://WWW.EXAMPLE.COM:443/#section'), expected);
  assert.equal(
    getUserWebUrlIdentity('https://www.example.com/path/'),
    getUserWebUrlIdentity('https://www.example.com/path'),
  );
  assert.notEqual(getUserWebUrlIdentity('http://www.example.com'), expected);
});
