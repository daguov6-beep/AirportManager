import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { collectExitEvidence, scoreSingleNodePurity, summarizePurityMap } from '../lib/purity.mjs';

// All observations are fixtures. This file never calls a controller or an IP service.
const sign = ip => createHmac('sha256', 'test-only').update('airport-exit-v1\0').update(ip).digest('hex');
const a = '8.8.8.8';
const b = '1.1.1.1';
const same = ip => ({ipInfo: {ip}, ipSb: {ip}});
const none = {exitProof:'', exitConflict:false, exitSources:0};

test('requires at least two named providers and no raw addresses in the result', () => {
  assert.deepEqual(collectExitEvidence({}, sign), none);
  assert.deepEqual(collectExitEvidence({ipInfo:{ip:a}, unknown:{ip:a}}, sign), {...none,exitSources:1});
  assert.deepEqual(collectExitEvidence(same(a), sign), {...none,exitProof:sign(a),exitSources:2});
  assert.deepEqual(collectExitEvidence({trace:{ip:a},ipApiIs:{ip:a},...same(a)}, sign),
      {...none,exitProof:sign(a),exitSources:4});
  assert.notEqual(collectExitEvidence(same(a), sign).exitProof, collectExitEvidence(same(b), sign).exitProof);
});

test('IPv6 case and zero compression do not change the proof', () => {
  const canonical = '2606:4700:4700::abcd';
  const expanded = '2606:4700:4700:0000:0000:0000:0000:ABCD';
  const rec = collectExitEvidence({trace:{ip:canonical},ipApiIs:{ip:expanded}}, sign);
  assert.deepEqual(rec, {...none,exitProof:sign(canonical),exitSources:2});
});

test('a conflicting minority or mixed address families prevent signing', () => {
  const forbid = () => { throw Error('unexpected sign'); };
  for (const ip of [b, '2606:4700:4700::1111']) {
    let calls = 0;
    const evidence = collectExitEvidence({trace:{ip},ipApiIs:{ip:a},...same(a)}, () => { calls++; forbid(); });
    assert.deepEqual(evidence,{...none,exitConflict:true,exitSources:4});
    assert.equal(calls, 0);
  }
});

test('private, special, malformed and scoped values are never signed', () => {
  let calls = 0;
  const invalid = [
    '', null, undefined, 7, [a], {ip:a}, ' 8.8.8.8', '8.8.8.8\n', '8.8.8.8:80', '8.8.8.8/32',
    '08.8.8.8', '8.8.8', '0x08080808', '8.8.8.256', '8.8.8.8,8.8.8.8',
    '0.0.0.0', '10.0.0.1', '100.64.0.1', '100.127.255.255', '127.0.0.1', '169.254.0.1',
    '172.31.0.1', '192.0.0.1', '192.0.2.1', '192.88.99.1', '192.168.1.1', '198.18.0.1',
    '198.51.100.10', '203.0.113.1', '224.0.0.1', '240.0.0.1', '255.255.255.255',
    '::', '::1', '::ffff:10.0.0.1', '::ffff:8.8.8.8', '64:ff9b::1', '100::1',
    '2001::1', '2001:2::1', '2001:20::1', '2001:DB8::1', '2002:808:808::1',
    '3ffe:1::1', '3fff:fff::1', 'fd00::1', 'fe80::1', 'ff02::1',
    '2606::1%eth0', '[2606::1]', '2606::1::2', '2606::1/64', '2606::GGGG',
  ];
  for (const ip of invalid) {
    const check = input => collectExitEvidence(input, x => { calls++; return sign(x); });
    assert.deepEqual(check(same(ip)), none);
    assert.equal(check({...same(a),trace:{ip}}).exitProof, '');
  }
  assert.equal(calls, 0);
});

test('missing, broken or malformed signatures do not produce proof', () => {
  for (const fn of [undefined, () => { throw Error('signer unavailable'); }, () => a,
    () => 'z'.repeat(64), () => 'd'.repeat(63), () => [sign(a)]]) {
    assert.deepEqual(collectExitEvidence(same(a), fn), {...none,exitSources:2});
  }
});

test('proof stays in the internal record without changing purity scoring or leaking through summaries', () => {
  const input = {nodeName:'test', chatgptDelay:120, exitInfo:{exitCountry:'US',sourcesHit:3,resVotes:1}};
  const proof = collectExitEvidence(same(a), sign);
  const record = scoreSingleNodePurity({...input,exitInfo:{...input.exitInfo,...proof}});
  assert.equal(record.exitProof, sign(a));
  assert.equal(record.score, scoreSingleNodePurity(input).score);
  assert.ok(!JSON.stringify(record).includes(a));
  assert.ok(!record.summary.includes(sign(a)));
  for (const fullDetails of [true,false]) {
    const summary = summarizePurityMap({test:record},{fullDetails});
    assert.ok(!JSON.stringify(summary).includes(sign(a)));
    assert.equal(summary.nodes[0].exitVerified, true);
    assert.equal(summary.nodes[0].exitSources, 2);
    assert.equal(record.exitProof, sign(a));
  }
});

test('missing, inconsistent or malformed evidence defaults to no proof', () => {
  const ok = collectExitEvidence(same(a), sign);
  for (const exitInfo of [null, {}, {...ok,exitSources:1}, {...ok,exitSources:5},
    {...ok,exitSources:2.1}, {...ok,exitConflict:true}, {...ok,exitConflict:undefined},
    {...ok,exitProof:a}]) {
    assert.equal(scoreSingleNodePurity({exitInfo}).exitProof,'');
  }
});
