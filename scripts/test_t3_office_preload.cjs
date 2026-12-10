'use strict';

const assert = require('node:assert/strict');
const {mkdirSync, mkdtempDisposableSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const test = require('node:test');
const {pathToFileURL} = require('node:url');

const operatorScopeKey = 'AI_OFFICE_ALLOWED_PROVIDER_INSTANCE_IDS';
test.before(() => { delete process.env[operatorScopeKey]; });

const installedBundle = 'server-B8LwMtOy.mjs';
const fakeServer = [
  '#!/usr/bin/env node',
  'const fn = () => implementation => implementation;',
  'const effect = (_, implementation) => implementation;',
  'const OrchestratorMcpService = { of: methods => methods };',
  'function* failure$2(code, message) { return { code, message }; }',
  'function* loadThreadCaller(scope) { return { scope, parent: { thread: scope.thread, run: scope.run } }; }',
  'const latestActiveRun = parent => parent.run;',
  'function* backgroundSubagentRun() {}',
  'const remoteTarget = (scope, id) => id === scope.environmentId ? void 0 : id;',
  'function* requireCapability() {}',
  'function* requireThreadScope(scope) { return scope; }',
  'const remoteDelegation = { *delegate(scope) { scope.events.push("remote"); return { taskId: "remote" }; } };',
  'function* readTask() { return "remote"; }',
  'const threadManagement = { *hasReceipt(commandId) { return commandId === "accepted"; } };',
  'function* resolveTargetRechecking({ parent }) { return { modelSelection: parent.thread.resolved }; }',
  'function* resolveRuntimeMode() {}',
  'const make$12 = (function* () {',
  '\treturn OrchestratorMcpService.of({',
  '\t\tscheduleTask: fn("OrchestratorMcpService.scheduleTask")(function* () {}),',
  '\t\tcapabilities: fn("OrchestratorMcpService.capabilities")(function* (scope, input = {}) {',
  '\t\t\tscope.events.push({ capabilityScope: scope, input });',
  '\t\t\treturn scope.available;',
  '\t\t}),',
  '\t\tdelegateTask: fn("OrchestratorMcpService.delegateTask")(function* (callerScope, input) {',
  '\t\t\tconst environmentId = input.target === void 0 ? void 0 : remoteTarget(callerScope, input.target.environmentId);',
  '\t\t\tif (input.target !== void 0 && environmentId !== void 0) {',
  '\t\t\t\tyield* requireCapability(callerScope);',
  '\t\t\t\tconst scope = yield* requireThreadScope(callerScope, "delegate_task");',
  '\t\t\t\tconst { taskId } = yield* remoteDelegation.delegate(scope, {',
  '\t\t\t\t\t...input,',
  '\t\t\t\t\ttarget: {',
  '\t\t\t\t\t\t...input.target,',
  '\t\t\t\t\t\tenvironmentId',
  '\t\t\t\t\t}',
  '\t\t\t\t});',
  '\t\t\t\treturn yield* input.mode === "wait" ? awaitTask(scope, taskId, taskId, input.timeoutMs) : readTask(scope, taskId, false, true);',
  '\t\t\t}',
  '\t\t\tconst { scope, parent } = yield* loadThreadCaller(callerScope, "delegate_task");',
  '\t\t\tif (input.target?.projectId !== void 0 && input.target.projectId !== parent.thread.projectId) return yield* failure$2("invalid_request", "A local task runs in this thread\'s project. Omit target.projectId, or pass target.environmentId to run it in that environment\'s project.");',
  '\t\t\tconst parentRun = latestActiveRun(parent) ?? (yield* backgroundSubagentRun(scope, parent.thread.id));',
  '\t\t\tif (parentRun === void 0 || parentRun.rootNodeId === null || parentRun.providerInstanceId !== scope.thread.providerInstanceId) return yield* failure$2("parent_not_active", "Delegated tasks require an active run owned by this MCP provider session.");',
  '\t\t\tconst commandId = input.clientRequestId;',
  '\t\t\tconst isRetryOfAcceptedDelegation = yield* threadManagement.hasReceipt(commandId);',
  '\t\t\tconst target = yield* resolveTargetRechecking({',
  '\t\t\t\tparent,',
  '\t\t\t\tskipAgentModeRefusal: isRetryOfAcceptedDelegation',
  '\t\t\t});',
  '\t\t\tconst runtimeMode = yield* resolveRuntimeMode(parent.thread.runtimeMode, input.runtimeMode, target);',
  '\t\t\tif (isRetryOfAcceptedDelegation) return "existing";',
  '\t\t\tscope.events.push("dispatched");',
  '\t\t\treturn input.task;',
  '\t\t})',
  '\t});',
  '});',
  'const layer$40 = effect(OrchestratorMcpService, make$12);',
  'const make$127 = (_, tool) => tool;',
  'const DelegateTaskTool = make$127("delegate_task", {',
  '\tdescription: "Start one child agent with only `task`. No parent history. Separate checkout or PR per child: `isolation:\'worktree\'`. Keep `taskId` for `task_status` and `task_cancel`. No secrets in `task`.",',
  '});',
  'export const toolDescription = DelegateTaskTool.description;',
  'export const service = layer$40().next().value;',
].join('\n');

test.before(() => import('./t3-office-preload.mjs'));

function fixture(t, {version = '0.1.13', source = fakeServer, filename = installedBundle, skipBundle = false} = {}) {
  const directory = mkdtempDisposableSync(join(tmpdir(), 't3-office-preload-'));
  t.after(() => directory.remove());
  const dist = join(directory.path, 'apps', 'server', 'dist');
  mkdirSync(dist, {recursive: true});
  writeFileSync(join(directory.path, 'package.json'), JSON.stringify({name: 't3code-server', version}));
  writeFileSync(join(dist, filename), source);
  const startupModules = ['bin.mjs', 'binMain-B5Mlz8G0.mjs', 'binCli-C5P4VwmJ.mjs', filename];
  for (const [index, name] of startupModules.slice(0, -1).entries()) {
    writeFileSync(join(dist, name), skipBundle && index === 2 ? 'export const service = {};' :
      `const next = await import("./${startupModules[index + 1]}");
       export const {service, toolDescription} = next;`);
  }
  return {entry: pathToFileURL(join(dist, 'bin.mjs')), bundle: pathToFileURL(join(dist, filename))};
}

const assignmentId = 'a87c0cc1-656e-4db3-93ce-f4fffe1f8600';
const defaultTask = 'AI Office delegation: {"request":{"taskType":"run_tests","routing":{"policyVersion":2,"role":"TestExecutor","assignmentId":"' + assignmentId + '"}}}\nRun the prescribed checks.';

function delegation(driverKind, model, id, value) {
  const providerInstanceId = `${driverKind}-workspace`;
  const options = [{id, value}];
  const available = {providers: [{
    providerInstanceId, driverKind, canRunChildTask: true, canRunCrossProviderChildTask: true,
    models: [{id: model, options: [{id, values: [value]}]}],
  }]};
  const scope = {
    available, environmentId: 'local', events: [], run: {rootNodeId: 'root', providerInstanceId},
    thread: {providerInstanceId, resolved: {instanceId: providerInstanceId, model, options}},
  };
  return {scope, input: {target: {providerInstanceId, model, options}, task: defaultTask}};
}

test('preload permits policy targets from the exact caller for each T3 provider', async t => {
  const {service, toolDescription} = await import(fixture(t).entry.href);
  assert.match(toolDescription, /first eligible exact target/);
  assert.ok(toolDescription.includes(defaultTask.split('\n')[0]));
  for (const [driver, model, id, value] of [
    ['codex', 'gpt-6-luna', 'reasoningEffort', 'low'],
    ['claudeAgent', 'claude-haiku-5-5', 'effort', 'low'],
    ['antigravity', 'gemini-4-hydrogen', 'thought_level', 'low'],
  ]) {
    const {scope, input} = delegation(driver, model, id, value);
    scope.thread.resolved.options = [...input.target.options, {id: 'unrelatedPreference', value: true}];
    assert.equal(service.delegateTask(scope, input).next().value, input.task);
    assert.strictEqual(scope.events[0].capabilityScope, scope);
    assert.deepEqual(scope.events[0].input, {});
    assert.deepEqual(scope.events.slice(1), ['dispatched']);
  }
});

test('preload rejects unavailable, malformed, remote and changed targets before dispatch', async t => {
  const {service} = await import(fixture(t).entry.href);
  for (const [change, expected] of [
    [({scope, input}) => { input.capabilities = scope.available; scope.available = {providers: []}; }, /No eligible/],
    [({input}) => { input.task = 'Run tests.'; }, /Start the task/],
    [({input}) => { input.task = 'AI Office delegation: {"request":{"taskType":"run_tests"}}\nRun tests.'; }, /policyVersion: 2/],
    [({input}) => { input.task = defaultTask.replace(',"assignmentId":"' + assignmentId + '"', ''); }, /assignmentId.*UUID v4/],
    [({scope}) => {
      scope.available.runtimeMode = 'full-access';
      scope.available.providers[0].runtimeModes = ['approval-required'];
    }, /provider_runtime_unavailable/],
    [({input}) => { input.target.options = [{id: 'reasoningEffort', value: 'high'}]; }, /exact providerInstanceId/],
    [({input}) => { input.target.options = [...input.target.options, ...input.target.options]; }, /unique IDs/],
    [({input}) => { input.target.environmentId = 'remote'; }, /verify capabilities/],
    [({scope}) => { scope.thread.resolved.model = 'gpt-6.2-sol'; }, /resolved a different/],
    [({scope}) => { scope.thread.resolved.instanceId = 'other'; }, /resolved a different/],
    [({scope}) => { scope.thread.resolved.options = [{id: 'reasoningEffort', value: 'high'}]; }, /resolved a different/],
  ]) {
    const {scope, input} = delegation('codex', 'gpt-6-luna', 'reasoningEffort', 'low');
    change({scope, input});
    const result = service.delegateTask(scope, input).next().value;
    assert.equal(result.code, 'invalid_request');
    assert.match(result.message, expected);
    assert.equal(scope.events.some(event => typeof event === 'string'), false);
    if (input.target.environmentId === 'remote') assert.deepEqual(scope.events, []);
  }
});

test('preload applies operator provider scope when validating a request assertion', async t => {
  const {service} = await import(fixture(t).entry.href);
  const {scope, input} = delegation('codex', 'gpt-6-luna', 'reasoningEffort', 'low');
  const claude = delegation('claudeAgent', 'claude-haiku-5-5', 'effort', 'low');
  scope.available.providers.push(claude.scope.available.providers[0]);
  t.after(() => { delete process.env[operatorScopeKey]; });
  process.env[operatorScopeKey] = input.target.providerInstanceId;
  const ids = [input.target.providerInstanceId, claude.input.target.providerInstanceId];
  const task = 'AI Office delegation: ' + JSON.stringify({request: {taskType: 'run_tests',
    routing: {policyVersion: 2, role: 'TestExecutor', assignmentId, allowedProviderInstanceIds: ids}}});
  const rejected = service.delegateTask(scope, {...input, task}).next().value;
  assert.equal(rejected.code, 'invalid_request');
  assert.match(rejected.message, /must match the provider IDs/);
  assert.equal(scope.events.includes('dispatched'), false);
  assert.equal(service.delegateTask(scope, input).next().value, input.task);
});

test('accepted replays preserve the native receipt even after provider availability changes', async t => {
  const {service} = await import(fixture(t).entry.href);
  const {scope, input} = delegation('codex', 'gpt-6-luna', 'reasoningEffort', 'low');
  scope.available.providers[0].canRunChildTask = false;
  scope.thread.resolved.options = [{id: 'reasoningEffort', value: 'high'}];

  assert.equal(service.delegateTask(scope, {...input, clientRequestId: 'accepted'}).next().value, 'existing');
  assert.deepEqual(scope.events, []);
  const failure = service.delegateTask(scope, {...input, clientRequestId: 'fresh'}).next().value;
  assert.equal(failure.code, 'invalid_request');
  assert.match(failure.message, /No eligible/);
  assert.equal(scope.events.some(event => typeof event === 'string'), false);
});

test('preload refuses changed T3 builds and injection points', async t => {
  const wrongVersion = fixture(t, {version: '0.1.14'});
  await assert.rejects(import(wrongVersion.entry.href), /requires T3 server 0\.1\.13/);
  const renamed = fixture(t, {filename: 'server-changed.mjs'});
  await assert.rejects(import(renamed.entry.href), /cannot access T3 server bundle/);
  await assert.rejects(import(renamed.bundle.href), /requires T3 server bundle/);
  const changedRoute = fixture(t, {skipBundle: true});
  await assert.rejects(import(changedRoute.entry.href), /could not verify the T3 0\.1\.13 startup route/);
  const changedHandler = fixture(t, {source: fakeServer.replace('OrchestratorMcpService.delegateTask', 'differentHandler')});
  await assert.rejects(import(changedHandler.entry.href), /could not verify the T3 0\.1\.13 server handlers/);
});
