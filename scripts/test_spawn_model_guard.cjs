'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const test = require('node:test');
const { resolveSelection } = require('./model-selection.cjs');

const script = path.join(__dirname, 'spawn-model-guard.cjs');
const t3Markers = ['T3CODE_THREAD_ID', 'T3CODE_CLI_PATH', 'T3CODE_DESKTOP_HOST_SCOPE'];
const hookEnv = { ...process.env };
for (const marker of t3Markers) {
  delete hookEnv[marker];
}

const taskType = 'git_status';
const profile = resolveSelection({ taskType }).candidates[0];
const otherProfile = resolveSelection({ taskType: 'related_multi_file_change' }).candidates[0];
const { taskName } = require('./spawn-task-selection.cjs');
const name = taskName('test_status', { taskType });
const toolInput = { model: profile.model, reasoning_effort: profile.reasoning_effort, task_name: name, fork_turns: 'none' };
function runHook(tool_input, tool_name = 'spawn_agent', hook_event_name = 'PreToolUse', env = hookEnv) {
  return runRawHook(JSON.stringify({ tool_input, tool_name, hook_event_name }), env);
}

function runRawHook(input, env = hookEnv) {
  const result = spawnSync(process.execPath, [script], { input, encoding: 'utf8', env });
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
  assert.deepEqual(runHook(toolInput, 'spawn_agent', 'PreToolUse', { ...hookEnv, T3CODE_THREAD_ID: '' }), {});
  assert.deepEqual(runHook(toolInput, 'Agent'), {});
  assert.deepEqual(runHook({ ...toolInput, message: 'gAAAAAB_encrypted_payload' }, 'collaborationspawn_agent'), {});
  assert.deepEqual(runHook({ ...toolInput, message: 'AI Office selection: {"taskType":"ai_office_operations_design"}' }), {});
});

test('ignores non-spawn and non-PreToolUse calls', () => {
  assert.deepEqual(runHook({}, 'followup_task'), {});
  assert.deepEqual(runHook({}, 'spawn_agent', 'PostToolUse'), {});
});

test('denies otherwise valid native spawns in T3 Code', () => {
  for (const marker of t3Markers) {
    const env = { ...hookEnv, [marker]: 'test-value' };
    for (const toolName of ['spawn_agent', 'collaboration.spawn_agent', 'Agent']) {
      assertDenied(runHook(toolInput, toolName, 'PreToolUse', env), /T3 Code.*delegate_task/);
    }
  }
});

test('checks T3 Code before spawn policy and ignores delegate_task', () => {
  const env = { ...hookEnv, T3CODE_THREAD_ID: 'test-thread' };
  assertDenied(runHook({}, 'spawn_agent', 'PreToolUse', env), /T3 Code.*delegate_task/);
  assert.deepEqual(runHook({}, 'delegate_task', 'PreToolUse', env), {});
  assert.deepEqual(runHook({}, 'spawn_agent', 'PostToolUse', env), {});
});

test('denies malformed events or missing/invalid task metadata', () => {
  assertDenied(runRawHook('{invalid'), /Invalid hook JSON/);
  assertDenied(runHook({ ...toolInput, task_name: 'test_status', message: 'AI Office selection: {"taskType":"git_status"}' }), /Set task_name/);
  assertDenied(runHook({ ...toolInput, task_name: 'test_status__aox_7b' }), /Invalid task_name selection payload/);
  assertDenied(runHook({ ...toolInput, task_name: 'test_status__ao_git__status' }), /Invalid task_name selection payload/);
});

test('preserves composite and evidence-based exceptions without reading messages', () => {
  const request = { taskTypes: ['git_status', 'related_multi_file_change'], compositeReason: 'context_continuity',
    risk: { taskType: 'deep_core_system_verification', evidence: 'review_scope_1' } };
  const advancedProfile = resolveSelection(request).candidates[0];
  const advancedName = taskName('review_scope', request);
  assert.deepEqual(runHook({ ...toolInput, task_name: advancedName, ...advancedProfile, message: 'gAAAAAB_encrypted' }, 'collaborationspawn_agent'), {});
  assertDenied(runHook({ ...toolInput, task_name: advancedName }), /ineligible/);
  assert.throws(() => taskName('review_scope', { ...request, risk: { ...request.risk, evidence: 'private free text' } }), /non-sensitive identifiers/);
});
test('validates actual arguments and rejects inherited or wrong-tier profiles', () => {
  const { model, reasoning_effort } = otherProfile;
  assertDenied(runHook({ ...toolInput, model, reasoning_effort }), /Model and reasoning effort|Model and reasoning_effort/);
  assertDenied(runHook({ ...toolInput, model: undefined }), /AI Office model selection/);
  assertDenied(runHook({ ...toolInput, reasoning_effort: undefined }), /AI Office model selection/);
});

test('denies fork modes where the current spawn tool cannot apply overrides', () => {
  assertDenied(runHook({ ...toolInput, fork_turns: undefined }), /fork_turns/);
  assertDenied(runHook({ ...toolInput, fork_turns: 'all' }), /fork_turns/);
});
