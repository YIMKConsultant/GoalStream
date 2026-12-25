import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as alerts from './securityAlerts.js';

const mails: { subject: string; text: string; html: string }[] = [];
const tick = () => new Promise((r) => setTimeout(r, 20));
beforeEach(() => {
  mails.length = 0;
  alerts.reset();
  alerts.setSender(async (m) => { mails.push(m); });
  delete process.env.SECURITY_ALERT_MAX_PER_HOUR;
});

test('password guessing from one address: one detailed mail', async () => {
  const who = { ip: '203.0.113.7', country: 'MY', userAgent: 'python-requests/2.31' };
  for (let i = 0; i < 12; i++) alerts.loginFailed(who, i % 2 ? 'admin' : 'root', null);
  await alerts.flushUrgent();
  assert.equal(mails.length, 1);
  assert.match(mails[0].subject, /WARNING: Password guessing from 203\.0\.113\.7/);
  assert.match(mails[0].text, /Usernames tried\s+root, admin/);
  assert.match(mails[0].text, /IP address\s+203\.0\.113\.7 \(MY\)/);
  assert.match(mails[0].text, /python-requests/);
  assert.match(mails[0].text, /abuseipdb\.com\/check\/203\.0\.113\.7/);
});

test('an admin\'s correct password with a wrong code is mailed at once, and repeats are counted', async () => {
  const who = { ip: '198.51.100.4', country: 'US', userAgent: 'Mozilla/5.0' };
  alerts.adminCodeFailed(who, { id: 1, username: 'boss' });
  await tick();
  assert.equal(mails.length, 1);
  assert.match(mails[0].subject, /CRITICAL: Correct password but wrong code on admin "boss"/);
  assert.match(mails[0].text, /change this account's password NOW/);
  alerts.adminCodeFailed(who, { id: 1, username: 'boss' });
  alerts.adminCodeFailed(who, { id: 1, username: 'boss' });
  await alerts.flushUrgent();
  assert.equal(mails.length, 1, 'repeats within 30 min are not mailed again');
});

test('credential stuffing across many addresses is detected', async () => {
  for (let i = 0; i < 45; i++) alerts.loginFailed({ ip: `198.51.100.${i % 12}` }, `user${i}`, null);
  await tick();
  await alerts.flushUrgent();
  const all = mails.map((m) => m.text).join('\n');
  assert.match(all, /Credential-stuffing attack: 40 failed sign-ins from 12 addresses/);
});

test('wrong password on an admin account and a lockout are warnings', async () => {
  const who = { ip: '192.0.2.50' };
  alerts.loginFailed(who, 'boss', { id: 7, username: 'boss', role: 'admin' }, 15);
  await alerts.flushUrgent();
  assert.equal(mails.length, 1);
  assert.match(mails[0].text, /Wrong password on admin account "boss"/);
  assert.match(mails[0].text, /Account "boss" locked after repeated wrong passwords/);
  assert.match(mails[0].subject, /2 attacks/);
});

test('routine events wait for the summary; floods escalate', async () => {
  alerts.rateLimited({ ip: '192.0.2.1' }, '/api/matches');
  await alerts.flushUrgent();
  assert.equal(mails.length, 0, 'info is not mailed on its own');
  await alerts.flushSummary();
  assert.equal(mails.length, 1);
  assert.match(mails[0].subject, /Summary: 1 event group \(FLOOD 1\)/);
  for (let i = 0; i < 16; i++) alerts.rateLimited({ ip: `203.0.113.${i}` }, '/api/matches');
  await tick();
  assert.ok(mails.some((m) => /Possible flood \/ DDoS: 15 addresses/.test(m.subject)));
});

test('the hourly cap moves extra urgent mails into the summary', async () => {
  process.env.SECURITY_ALERT_MAX_PER_HOUR = '1';
  alerts.raise({ level: 'warning', type: 'X', key: 'a', title: 'first', what: 'w' });
  await alerts.flushUrgent();
  alerts.raise({ level: 'warning', type: 'X', key: 'b', title: 'second', what: 'w' });
  await alerts.flushUrgent();
  assert.equal(mails.length, 1);
  process.env.SECURITY_ALERT_MAX_PER_HOUR = '5';
  await alerts.flushSummary();
  assert.match(mails[1].text, /second/);
  assert.match(mails[1].text, /over the hourly mail limit/);
});

test('attacker-controlled text is escaped in the HTML mail', async () => {
  for (let i = 0; i < 10; i++) alerts.loginFailed({ ip: '203.0.113.9' }, '<img src=x onerror=alert(1)>', null);
  await alerts.flushUrgent();
  assert.doesNotMatch(mails[0].html, /<img src=x/);
  assert.match(mails[0].html, /&lt;img src=x onerror=alert\(1\)&gt;/);
});
