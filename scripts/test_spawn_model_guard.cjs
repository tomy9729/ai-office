'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const test = require('node:test');
const { resolveSelection } = require('./model-selection.cjs');

const script = path.join(__dirname, 'spawn-model-guard.cjs');
const taskType = 'git_status';
const profile = resolveSelection({ taskType }).candidates[0];
const otherProfile = resolveSelection({ taskType: 'related_multi_file_change' }).candidates[0];
const selection = { taskType, reason: 'Run the specified status check.' };
const message = `AI Office selection: ${JSON.stringify(selection)}\nCollect the status output.`;
const toolInput = { model: profile.model, reasoning_effort: profile.reasoning_effort, message, fork_turns: 'none' };

function runHook(tool_input, tool_name = 'spawn_agent', hook_event_name = 'PreToolUse') {
  return runRawHook(JSON.stringify({ tool_input, tool_name, hook_event_name }));
}

function runRawHook(input) {
  const result = spawnSync(process.execPath, [script], { input, encoding: 'utf8' });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

function assertDenied(output, reason) {
  assert.equal(output.hookSpecificOutput?.hookEventName, 'PreToolUse');
  assert.equal(output.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(output.hookSpecificOutput.permissionDecisionReason, reason);
}

test('permits the matching model and effort on spawn_agent and Agent', () => {
  assert.deepEqual(runHook(toolInput), {});
  assert.deepEqual(runHook(toolInput, 'Agent'), {});
  assert.deepEqual(runHook({ ...toolInput, message: message.replace('\n', '\r\n') }), {});
});

test('ignores non-spawn and non-PreToolUse calls', () => {
  assert.deepEqual(runHook({}, 'followup_task'), {});
  assert.deepEqual(runHook({}, 'spawn_agent', 'PostToolUse'), {});
});

test('denies malformed input and incomplete selection headers', () => {
  assertDenied(runRawHook('{invalid'), /Invalid hook JSON/);
  assertDenied(runHook({ ...toolInput, message: 'Collect the status output.' }), /work context/);
  assertDenied(runHook({ ...toolInput, message: 'AI Office selection: {}\n  ' }), /work context/);
  assertDenied(runHook({ ...toolInput, message: 'AI Office selection: {invalid\nWork.' }), /valid JSON/);
  assertDenied(runHook({ ...toolInput, message: 'AI Office selection: {"taskType":"git_status","reason":" "}\nWork.' }), /concrete reason/);
});

test('validates actual arguments and rejects inherited or wrong-tier profiles', () => {
  const { model, reasoning_effort } = otherProfile;
  assertDenied(runHook({ ...toolInput, model, reasoning_effort }), /AI Office model selection/);
  assertDenied(runHook({ ...toolInput, model: undefined }), /AI Office model selection/);
  assertDenied(runHook({ ...toolInput, reasoning_effort: undefined }), /AI Office model selection/);
});

test('denies fork modes where the current spawn tool cannot apply overrides', () => {
  assertDenied(runHook({ ...toolInput, fork_turns: undefined }), /fork_turns/);
  assertDenied(runHook({ ...toolInput, fork_turns: 'all' }), /fork_turns/);
});
