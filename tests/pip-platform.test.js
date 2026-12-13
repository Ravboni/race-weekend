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
test('the platform client exposes no root commands', () => {
  const client = platform.createClient({setTimeout, clearTimeout});
  for (const name of ['rootCommand', 'rootStatus', 'cbcsCommand']) assert.equal(client[name], undefined);
});
test('quality choice never exceeds the current TV profile', () => {
  const cap = platform.resolve(tv({device: {modelName: 'OLED65C1'}}));
  assert.equal(platform.subHeight(cap, 1080), 720);
  assert.equal(platform.subHeight(cap, 540), 540);
  assert.equal(platform.subHeight(cap, 'garbage'), 720);
});
