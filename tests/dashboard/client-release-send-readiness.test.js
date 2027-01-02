// Focused PR #40 regression: queuing delivery always requires explicit server
// authorization; the combined action may prepare a draft before authorization.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(
  path.join(__dirname, '../../dashboard/client-release.js'), 'utf8'
);

test('Admin Send remains gated by server authorization', () => {
  assert.match(source,
    /el\('release-send'\)\.disabled=!canSend\(\)/);
  assert.match(source,
    /pkg\.can_send===true&&!dirty\(\)/);
  assert.match(source, /if\(exactApproved\.can_send!==true\)\s*throw Error/);
  assert.ok(source.indexOf('if(exactApproved.can_send!==true)') <
    source.indexOf("const queued=await rpc('admin_queue_package'"));
});

test('Approved package displays the server delivery-paused explanation', () => {
  assert.match(source, /pkg\?\.status==='APPROVED' && pkg\.send_blocked_reason/);
  assert.match(source, /Package APPROVED\. \$\{pkg\.send_blocked_reason\}/);
});
