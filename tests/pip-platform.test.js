'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const platform = require('../pip-platform');
function tv(extra) {
  return Object.assign({isWebOS: true, userAgent: 'Chrome/79.0', release: '6.5.3', device: {modelName: '43UP7500PSF'}}, extra);
}
test('webOS 6 and later get native PiP; known and unknown models have different limits', () => {
  const modern = platform.resolve(tv());
  assert.equal(modern.pip.available, true);
  assert.equal(modern.pip.mode, 'native');
  assert.equal(modern.pip.mainHeight, 1080);
  assert.equal(modern.pip.maxSubHeight, 1080);
  assert.equal(modern.pip.maxFrameRate, 50);
  assert.equal(platform.resolve(tv({device: {modelName: 'unknown'}})).pip.maxSubHeight, 720);
});
test('legacy webOS stays on a single feed, including the C9', () => {
  for (const extra of [{release: '4.10.2', userAgent: 'Chrome/53.0', device: {modelName: 'OLED55C9PSA'}}, {release: '5.0', userAgent: 'Chrome/68.0'}]) {
    const result = platform.resolve(tv(extra));
    assert.equal(result.pip.available, false);
    assert.equal(result.pip.mode, 'none');
  }
});
test('browser desktop and conflicting legacy release cannot use native PiP', () => {
  assert.equal(platform.resolve(tv({isWebOS: false, userAgent: 'Chrome/140.0'})).pip.available, false);
  assert.equal(platform.resolve(tv({release: '4.10.2', userAgent: 'Chrome/79.0'})).pip.available, false);
});
test('the platform client offers only the fixed HD fix commands as root', async () => {
  const calls = [];
  class Bridge {
    call(uri, params) {
      calls.push({uri, params: JSON.parse(params)});
      setTimeout(() => this.onservicecallback(JSON.stringify({returnValue: true, stdoutString: '{"protocol":1,"active":false}'})), 0);
    }
    cancel() {}
  }
  const client = platform.createClient({PalmServiceBridge: Bridge, setTimeout, clearTimeout});
  assert.equal(client.rootCommand, undefined);
  await assert.rejects(client.cbcsCommand('status; reboot'), /Invalid HD fix action/);
  await assert.rejects(client.cbcsCommand('enable'), /Invalid HD fix action/);
  assert.equal(calls.length, 0);
  await client.cbcsCommand('status');
  assert.equal(calls[0].uri, 'luna://org.webosbrew.hbchannel.service/exec');
  assert.equal(calls[0].params.command, 'sh /media/developer/apps/usr/palm/applications/com.ravboni.raceweekend/root-cbcs/control.sh status');
});
test('root status reports unknown when Homebrew does not answer', async () => {
  const client = platform.createClient({setTimeout, clearTimeout});
  assert.equal(await client.rootStatus(), 'unknown');
});
test('quality choice never exceeds the current TV profile', () => {
  const cap = platform.resolve(tv({device: {modelName: 'OLED65C1'}}));
  assert.equal(platform.subHeight(cap, 1080), 720);
  assert.equal(platform.subHeight(cap, 540), 540);
  assert.equal(platform.subHeight(cap, 'garbage'), 720);
});
