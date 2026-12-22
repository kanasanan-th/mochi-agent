import test from 'node:test';
import assert from 'node:assert/strict';
import { isBlockedIp, parsePublicUrl } from '../../src/main/services/web/ip-guard';

test('[happy] public addresses pass and every private or reserved IPv4 range is blocked', () => {
  for (const ok of ['8.8.8.8', '1.1.1.1', '93.184.216.34', '172.15.0.1', '172.32.0.1', '100.63.255.255', '11.0.0.1']) {
    assert.equal(isBlockedIp(ok), false, ok);
  }
  for (const bad of [
    '0.0.0.0',
    '10.0.0.1',
    '10.255.255.255',
    '100.64.0.1',
    '127.0.0.1',
    '127.255.255.254',
    '169.254.169.254',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '192.0.2.5',
    '198.18.0.1',
    '198.19.255.255',
    '224.0.0.1',
    '239.1.1.1',
    '240.0.0.1',
    '255.255.255.255'
  ]) {
    assert.equal(isBlockedIp(bad), true, bad);
  }
});

test('[happy] IPv6: loopback, private, link-local, multicast and mapped IPv4 are blocked, public ones pass', () => {
  for (const bad of [
    '::',
    '::1',
    'fc00::1',
    'fd12:3456::1',
    'fe80::1',
    'fe80::abcd%eth0',
    'ff02::1',
    '2001:db8::1',
    '::ffff:127.0.0.1',
    '::ffff:10.0.0.1',
    '::ffff:7f00:1',
    '64:ff9b::a00:1',
    '2002:7f00:1::1',
    '0:0:0:0:0:0:0:1'
  ]) {
    assert.equal(isBlockedIp(bad), true, bad);
  }
  for (const ok of ['2606:4700:4700::1111', '2001:4860:4860::8888', '::ffff:8.8.8.8', '64:ff9b::808:808']) {
    assert.equal(isBlockedIp(ok), false, ok);
  }
});

test('[error] text that is not an address is blocked, never allowed', () => {
  for (const junk of ['', 'localhost', 'example.com', '1.2.3', '999.1.1.1', '1.2.3.4.5', ':::', '1::2::3', 'gggg::1']) {
    assert.equal(isBlockedIp(junk), true, junk);
  }
});

test('[happy] ordinary public http and https URLs pass', () => {
  for (const ok of [
    'https://example.com/',
    'http://sub.example.co.uk/a?b=c#d',
    'https://example.com:8443/x',
    'http://8.8.8.8/',
    'https://[2606:4700:4700::1111]/'
  ]) {
    assert.equal(parsePublicUrl(ok).ok, true, ok);
  }
});

test('[error] the URL forms that reach the local machine or network are refused', () => {
  const refused = [
    'http://localhost/',
    'http://127.0.0.1/',
    'http://127.1/',
    'http://2130706433/',
    'http://0x7f000001/',
    'http://0177.0.0.1/',
    'http://[::1]/',
    'http://[::ffff:127.0.0.1]/',
    'http://169.254.169.254/latest/meta-data/',
    'http://10.0.0.5/',
    'http://192.168.0.1/',
    'http://intranet/',
    'http://printer.local/',
    'http://db.internal/',
    'http://x.localhost/',
    'http://router.lan/',
    'ftp://example.com/',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'data:text/html,hi',
    'gopher://example.com/',
    'http://user:pw@example.com/',
    'http://example.com:22/',
    'http://example.com:6379/',
    'http://example.com:3306/',
    'http://example.com/a b',
    'https://example.com/a\nb',
    '',
    'not a url',
    'http://'
  ];
  for (const bad of refused) assert.equal(parsePublicUrl(bad).ok, false, JSON.stringify(bad));
  assert.equal(parsePublicUrl(null).ok, false);
  assert.equal(parsePublicUrl(`https://example.com/${'a'.repeat(2000)}`).ok, false, 'too long');
});

test('[perf] checking many addresses stays fast', () => {
  const t0 = performance.now();
  for (let i = 0; i < 20_000; i++) {
    isBlockedIp(`${(i >> 8) & 255}.${i & 255}.1.1`);
    isBlockedIp(`2606:4700:${(i & 0xffff).toString(16)}::1`);
  }
  assert.ok(performance.now() - t0 < 1500);
});
