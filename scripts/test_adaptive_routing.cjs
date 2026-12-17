'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFile} = require('node:child_process');
const {promisify} = require('node:util');
const {generateKeyPairSync, randomUUID, sign} = require('node:crypto');
const {test} = require('node:test');
const adaptive = require('./adaptive-routing.cjs');
const evidence = require('./routing-evidence.cjs');
const {select, guardNative} = require('./workflow/select.cjs');
const {taskName, selectionFromTaskName} = require('./spawn-task-selection.cjs');
const {resolveT3Selection} = require('./t3-model-selection.cjs');
const {validateT3Delegation, verifyResolved} = require('./t3-delegation-guard.cjs');

const config = {halfLifeDays: 30, minSamples: 3, sensitivity: 3, exploration: true};
const now = Date.parse('2026-12-15T00:00:00Z');
const ui = {types: ['custom_ui_design'], role: 'Implementer', host: 't3', taskTier: 'T3',
  capabilities: {visual: {weight: 1, minimum: 0}}, tools: [], modalities: [], contextTokens: 0,
  risk: 'low', verification: ['requirements', 'artifact'], preferences: {quality: 1}, project: null, environment: null, maxCost: null, maxLatencyMs: null};
const candidate = (brand, model, overrides = {}) => {
  const p = adaptive.profile('t3', {brand, model, modelVersion: 'v1', ...overrides});
  return {profile: p, target: {providerInstanceId: p.instanceId, model: p.model, options: p.options}};
};
const one = candidate('a', 'one');
const two = candidate('b', 'two');
const run = (entries, task = ui, rows = [], settings = config, seed = 'same') =>
  adaptive.evaluate({entries, task, config: settings, evidenceRows: rows, now, seed});
const samples = (count, entry, score, task = ui, at = now) => Array.from({length: count}, () =>
  ({profile: entry.profile, task, score, state: score >= 0.75 ? 'verified_success' : 'quality_failure',
    evidence: {checks: {requirements: 1, artifact: 1}}, confidence: 1, at: new Date(at).toISOString()}));

test('cold brand probabilities ignore model and instance counts; new brands renormalize', () => {
  const result = run([one, two, candidate('a', 'one', {instanceId: 'backup'}), candidate('a', 'other')]);
  assert.deepEqual(result.probabilities.map(p => [p.brand, p.initial, p.expected]), [['a', 0.5, 0.5], ['b', 0.5, 0.5]]);
  assert.deepEqual(run([one]).probabilities.map(p => p.expected), [1]);
  assert.ok(run([one, two, candidate('c', 'new')]).probabilities.every(p => p.expected === 1 / 3));
  assert.equal(candidate('a', 'one', {instanceId: 'backup'}).profile.profileId, one.profile.profileId);
  assert.notEqual(candidate('a', 'one', {modelVersion: 'v2'}).profile.profileId, one.profile.profileId);
  assert.notEqual(candidate('a', 'one', {revision: 'alias_target_v2'}).profile.profileId, one.profile.profileId);
  assert.notEqual(candidate('a', 'one', {options: {effort: 'new'}}).profile.profileId, one.profile.profileId);
});

test('shrinkage, context, decay and high risk gates use separate signals', () => {
  const current = [...samples(8, one, 0.8), ...samples(8, two, 0.45)];
  const corrected = run([one, two], ui, current);
  assert.ok(corrected.probabilities[0].expected > 0.5);
  assert.ok(corrected.probabilities[1].expected < 0.5);
  assert.ok(corrected.probabilities[0].quality > corrected.probabilities[1].quality);
  assert.equal(corrected.eligible.find(item => item.profile.brand === 'a').lifecycle, 'active');
  const single = run([one, two], ui, samples(1, one, 1));
  assert.ok(single.probabilities[0].expected < 0.56);
  const other = {...ui, types: ['async_debug'], capabilities: {concurrency: {weight: 1, minimum: 0}}};
  assert.deepEqual(run([one, two], other, current).probabilities.map(p => p.expected), [0.5, 0.5]);
  assert.deepEqual(run([one, two], {...ui, taskTier: 'T4'}, current).probabilities.map(p => p.expected), [0.5, 0.5]);
  const old = run([one, two], ui, samples(12, one, 1, ui, now - 365 * 86400000));
  assert.ok(old.probabilities[0].expected < 0.501);
  const high = {...ui, risk: 'high'};
  assert.equal(run([one], high, samples(3, one, 1, high)).eligible.length, 1);
  assert.equal(run([one], high, samples(2, one, 1, high)).eligible.length, 0);
  assert.equal(run([candidate('a', 'one', {modelVersion: null})], high, current).eligible.length, 0);
  assert.equal(run([one], high, samples(20, one, 0, high)).eligible.length, 0);
  const highScoreFailure = samples(20, one, 0.9, high).map(row => ({...row, state: 'quality_failure'}));
  assert.equal(run([one], high, highScoreFailure).eligible.length, 0);
  assert.equal(run([one], {...high, verification: ['requirements', 'artifact', 'tests']},
    samples(10, one, 1, high)).eligible.length, 0);
  assert.equal(run([one], high, samples(3, one, 1, high)).explorationRate, 0);
});

test('hard constraints and conservative exploration apply per profile', () => {
  const task = {...ui, tools: ['repo'], modalities: ['image'], contextTokens: 1000,
    capabilities: {visual: {weight: 1, minimum: 0.7}}};
  const ready = {tools: ['repo'], modalities: ['image'], contextTokens: 2000, capabilities: {visual: 0.8}};
  const good = candidate('a', 'good', ready);
  const result = run([good, candidate('a', 'old', {...ready, lifecycle: 'retired'}),
    candidate('a', 'quota', {...ready, quotaPercent: 0}), candidate('b', 'denied', ready),
    candidate('a', 'tools', {...ready, tools: []}), candidate('a', 'modalities', {...ready, modalities: []}),
    candidate('a', 'context', {...ready, contextTokens: 900}), candidate('a', 'skill', {...ready, capabilities: {}})],
  task, [], {...config, allowedBrands: ['a']});
  assert.deepEqual(result.eligible.map(p => p.profile.model), ['good']);
  assert.deepEqual(result.excluded.map(p => p.reason), ['retired', 'quota_exhausted', 'brand_not_allowed',
    'required_tool_unavailable', 'required_modality_unavailable', 'context_limit', 'required_capability_unverified']);
  assert.ok(Array.from({length: 50}, (_, index) => run([one, two], ui, [], config, index)).some(r => r.exploring));
  assert.equal(run([one, two], ui, [], {...config, exploration: false}).explorationRate, 0);
});

function setup(t, mode = 'adaptive') {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'office-adaptive-'));
  const {privateKey, publicKey} = generateKeyPairSync('ed25519');
  const env = {
    AI_OFFICE_ROUTING_MODE: mode, AI_OFFICE_ROUTING_STATE_DIRECTORY: folder,
    AI_OFFICE_ROUTING_CONFIG: path.join(folder, 'operator.json'),
    AI_OFFICE_ROUTING_EVIDENCE_PUBLIC_KEY: path.join(folder, 'public.pem'),
    AI_OFFICE_ALLOWED_PROVIDER_INSTANCE_IDS: 'codex-main,claude-main',
  };
  const prior = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  fs.writeFileSync(env.AI_OFFICE_ROUTING_EVIDENCE_PUBLIC_KEY, publicKey.export({type: 'spki', format: 'pem'}));
  const operator = config => fs.writeFileSync(env.AI_OFFICE_ROUTING_CONFIG, JSON.stringify(config));
  operator({});
  t.after(() => {
    for (const [key, value] of Object.entries(prior)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    fs.rmSync(folder, {recursive: true, force: true});
  });
  return {folder, operator, signed: value =>
    ({...value, signature: sign(null, Buffer.from(evidence.digest(value), 'ascii'), privateKey).toString('base64')})};
}

const provider = (driverKind, model, option, providerInstanceId) => ({driverKind, providerInstanceId,
  canRunChildTask: true, canRunCrossProviderChildTask: true,
  models: [{id: model, version: '2026.12', options: [{id: option, values: ['new_effort']}]}]});
const capabilities = () => ({inheritedProviderInstanceId: 'codex-main', providers: [
  provider('codex', 'new-codex', 'reasoningEffort', 'codex-main'),
  provider('claudeAgent', 'new-claude', 'effort', 'claude-main'),
]});
const t3request = (overrides = {}) => ({taskType: 'general_function',
  routing: {policyVersion: 2, assignmentId: randomUUID(), role: 'Implementer', ...overrides}});

test('T3 pins learning but rechecks live authorization and claims one dispatch', t => {
  const {operator, signed} = setup(t);
  const caps = capabilities();
  const request = t3request();
  const selected = resolveT3Selection(request, caps);
  const {id, authorized} = selected.routingDecision;
  const command = {...request, routing: {...request.routing, decisionId: id}};
  const input = {request: command, capabilities: caps, target: authorized.target};
  assert.equal(selected.routingDecision.probabilities.length, 2);
  assert.deepEqual(resolveT3Selection(request, caps).routingDecision, selected.routingDecision);
  assert.throws(() => validateT3Delegation({...input, request}), /pinned/);
  assert.throws(() => validateT3Delegation({...input, target: {...input.target, options: {}}}), /exact/);
  const approval = validateT3Delegation(input);
  const resolved = {instanceId: authorized.instanceId, model: authorized.model,
    options: Object.entries(authorized.options).map(([key, value]) => ({id: key, value}))};
  assert.throws(() => verifyResolved(approval, {...resolved, options: []}), /different/);
  verifyResolved(approval, resolved);
  assert.throws(() => verifyResolved(approval, resolved), /already claimed/);
  const retry = {...request, routing: {...request.routing, attempts: [{tier: 'T3', target: authorized.target,
    reason: 'unavailable', executionState: 'before_start', evidence: 'proved'}]}};
  assert.throws(() => resolveT3Selection(retry, caps), /Reconcile/);
  const payload = {decisionId: id, source: 'operator-verification', receipt: evidence.digest('failure'),
    references: [evidence.digest('dispatch log')], state: 'infrastructure_failure', executionState: 'before_start',
    actualProfileId: null, completedAt: new Date().toISOString()};
  assert.throws(() => evidence.outcome(payload), /signature/);
  assert.equal(evidence.outcome(signed(payload)).score, null);
  assert.deepEqual(evidence.history(), []);
  assert.equal(resolveT3Selection(retry, caps).routingDecision.attempt, 1);
  const updated = structuredClone(caps);
  updated.providers.find(p => p.providerInstanceId === authorized.instanceId).models[0].version = 'new_alias_target';
  assert.throws(() => validateT3Delegation({...input, capabilities: updated}), /no longer authorized/);
  operator({halfLifeDays: 20});
  assert.throws(() => validateT3Delegation(input), /policy changed/);
});

test('quality learning requires signed receipts and successful independent checks; repeated imports are idempotent', t => {
  const {signed, folder} = setup(t);
  const caps = capabilities();
  const request = t3request();
  const {id, authorized} = resolveT3Selection(request, caps).routingDecision;
  validateT3Delegation({request: {...request, routing: {...request.routing, decisionId: id}}, capabilities: caps,
    target: authorized.target});
  const receipt = evidence.digest('accepted host receipt');
  const payload = {decisionId: id, source: 'independent-review', receipt, references: [evidence.digest('report')],
    state: 'verified_success', executionState: 'completed', actualProfileId: authorized.profileId,
    completedAt: new Date().toISOString(), checks: {requirements: 1, artifact: 1}};
  assert.throws(() => evidence.outcome(signed(payload)), /accepted host receipt/);
  evidence.receipt(signed({decisionId: id, receipt, acceptedAt: new Date().toISOString()}));
  payload.completedAt = new Date().toISOString();
  assert.throws(() => evidence.outcome(signed({...payload, checks: {requirements: 1}})), /every specified/);
  assert.deepEqual(evidence.outcome(signed(payload)), evidence.outcome(signed(payload)));
  assert.equal(evidence.history().length, 1);
  assert.equal(evidence.history()[0].score, 1);
  assert.equal(evidence.history()[0].confidence, 1);
  const review = {...t3request({role: 'Reviewer', implementationDecisionIds: [id]}), avoidModels: [authorized.model],
    taskType: 'general_code_review'};
  assert.notEqual(resolveT3Selection(review, caps).routingDecision.authorized.brand, authorized.brand);
  assert.throws(() => resolveT3Selection({...review, routing: {...review.routing, implementationDecisionIds: []}}, caps), /implementation/);
  assert.throws(() => resolveT3Selection({...review, routing: {...review.routing, role: 'QA'}}, caps), /work size/);
  assert.throws(() => resolveT3Selection({...t3request({role: 'QA', workSize: 'XL'}),
    taskType: 'deep_core_system_verification', avoidModels: [], routing: {...t3request({role: 'QA', workSize: 'XL'}).routing,
      implementationProviderInstanceIds: [], implementationDecisionIds: []}}, caps), /implementation/);
  const stored = path.join(folder, 'outcomes', id + '.json');
  const original = fs.readFileSync(stored);
  const tampered = JSON.parse(original);
  tampered.score = 0.9;
  tampered.integrity = evidence.digest({...tampered, integrity: undefined});
  fs.writeFileSync(stored, JSON.stringify(tampered));
  assert.throws(() => evidence.history(), /derived outcome score/);
  fs.writeFileSync(stored, original);
  assert.equal(evidence.history().length, 1);
});

test('native generic profile and short decision task name preserve exact guard arguments', t => {
  const {operator} = setup(t);
  operator({native: {codex: {schemaVersion: 1, source: 'operator', profiles: [
    {model: 'new-native', brand: 'openai', modelVersion: '2026.12', options: {reasoning_effort: 'new_effort'}},
  ]}}});
  const request = {taskType: 'general_function', nativeRouting: {assignmentId: randomUUID(), role: 'Implementer'},
    userOverride: {model: 'new-native', evidence: 'private text that stays out of the ledger'}};
  const selected = select({request});
  const actual = {model: selected.selected.model, reasoning_effort: selected.selected.reasoning_effort};
  const id = selected.routingDecision.id;
  assert.ok(!JSON.stringify(selected.routingDecision).includes('private text'));
  const pin = selectionFromTaskName(taskName('new_native', {routingDecision: id}));
  assert.throws(() => guardNative('codex', pin, actual, 'Reviewer'), /role differs/);
  assert.throws(() => guardNative('codex', pin, {...actual, reasoning_effort: 'wrong'}, 'Implementer'), /target differs/);
  assert.equal(guardNative('codex', pin, actual, 'Implementer'), true);
  assert.throws(() => guardNative('codex', pin, actual, 'Implementer'), /already claimed/);
});

test('concurrent processes publish complete immutable records and another process can reopen them', async t => {
  const {folder} = setup(t);
  const exec = promisify(execFile);
  const file = require.resolve('./routing-evidence.cjs');
  const ids = Array.from({length: 4}, (_, i) => evidence.digest(i));
  const script = 'const ledger = require(process.argv[1]); const id = process.argv[2]; ' +
    'const result = ledger.publish("fixture", id, {id, payload: process.argv[3]}); ' +
    'if (result.id !== id || result.payload.length !== 1024) process.exit(1);';
  await Promise.all(ids.flatMap(id => [1, 2].map(n => exec(process.execPath,
    ['-e', script, file, id, String(n).repeat(1024)]))));
  const reopened = await exec(process.execPath, ['-e',
    'console.log(JSON.stringify(require(process.argv[1]).events("fixture").map(event => event.id)))', file]);
  assert.deepEqual(JSON.parse(reopened.stdout), ids.sort());
  assert.equal(fs.readdirSync(path.join(folder, 'fixture')).length, ids.length);
});

test('shadow and rollback keep legacy selection through inventory, history and configuration faults', t => {
  const {operator, folder} = setup(t, 'shadow');
  const request = {taskType: 'general_function'};
  const shadow = select({request});
  assert.equal(shadow.routingDecision.mode, 'shadow');
  assert.equal(shadow.selected.model, shadow.best.model);
  operator({native: {codex: {profiles: 'invalid'}}});
  const fallback = select({request});
  assert.equal(fallback.selected.model, shadow.best.model);
  assert.equal(fallback.routingEvaluationStatus, 'unavailable');
  operator({});
  fs.mkdirSync(path.join(folder, 'outcomes'));
  fs.writeFileSync(path.join(folder, 'outcomes', evidence.digest('broken') + '.json'), 'invalid JSON');
  assert.equal(select({request}).routingEvaluationStatus, 'unavailable');
  const liveCaps = capabilities();
  liveCaps.providers[0].models = [{id: 'gpt-6.2-sol', options: [{id: 'reasoningEffort', values: ['medium']}]}];
  const liveRequest = t3request();
  const [legacyCandidate] = resolveT3Selection(liveRequest, liveCaps).candidates;
  const approval = validateT3Delegation({request: liveRequest, capabilities: liveCaps, target: legacyCandidate.target});
  assert.equal(approval.routingEvaluationStatus, 'unavailable');
  assert.deepEqual(approval.target, legacyCandidate.target);
  fs.rmSync(path.join(folder, 'outcomes'), {recursive: true});
  fs.writeFileSync(path.join(folder, 'decisions'), 'unusable directory');
  const native = {taskType: 'general_function', nativeRouting: {assignmentId: randomUUID(), role: 'Implementer'}};
  assert.equal(select({request: native}).routingEvaluationStatus, 'unavailable');
  const caps = capabilities();
  caps.providers[0].models = [{id: 'gpt-6.2-sol', options: [{id: 'reasoningEffort', values: ['medium']}]}];
  assert.equal(resolveT3Selection(t3request(), caps).routingEvaluationStatus, 'unavailable');
  fs.writeFileSync(process.env.AI_OFFICE_ROUTING_CONFIG, '{');
  assert.equal(select({request}).routingEvaluationStatus, 'unavailable');
  process.env.AI_OFFICE_ROUTING_MODE = 'adaptive';
  assert.throws(() => select({request: native}), SyntaxError);
  process.env.AI_OFFICE_ROUTING_MODE = 'legacy';
  const legacy = select({request});
  assert.equal(legacy.routingDecision, undefined);
  assert.deepEqual(legacy.selected, shadow.selected);
});

test('guard writes are optional in shadow after validating the exact target', t => {
  const {folder} = setup(t, 'shadow');
  const caps = capabilities();
  caps.providers[0].models = [{id: 'gpt-6.2-sol', options: [{id: 'reasoningEffort', values: ['medium']}]}];
  const request = t3request();
  const {id, authorized} = resolveT3Selection(request, caps).routingDecision;
  const native = select({request: {taskType: 'general_function',
    nativeRouting: {assignmentId: randomUUID(), role: 'Implementer'}}});
  const pin = {routingDecision: native.routingDecision.id};
  fs.writeFileSync(path.join(folder, 'guard'), 'unusable directory');
  const input = {request: {...request, routing: {...request.routing, decisionId: id}},
    capabilities: caps, target: authorized.target};
  const approved = validateT3Delegation(input);
  assert.deepEqual(approved.target, authorized.target);
  assert.equal(approved.routingEvaluationStatus, 'unavailable');
  assert.equal(approved.routingDecision, undefined);
  assert.throws(() => guardNative('codex', pin, {...native.selected, reasoning_effort: 'wrong'}, 'Implementer'), /target differs/);
  assert.throws(() => guardNative('codex', pin, native.selected, 'Reviewer'), /role differs/);
  assert.equal(guardNative('codex', pin, native.selected, 'Implementer'), true);

  process.env.AI_OFFICE_ROUTING_MODE = 'adaptive';
  const next = t3request();
  const adaptiveDecision = resolveT3Selection(next, caps).routingDecision;
  assert.throws(() => validateT3Delegation({request: {...next, routing: {...next.routing, decisionId: adaptiveDecision.id}},
    capabilities: caps, target: adaptiveDecision.authorized.target}), /EEXIST|ENOTDIR/);
});

test('stored receipt reads reject a signed receipt copied from another decision', t => {
  const {folder, signed} = setup(t);
  const caps = capabilities();
  const request = t3request();
  const {id, authorized} = resolveT3Selection(request, caps).routingDecision;
  validateT3Delegation({request: {...request, routing: {...request.routing, decisionId: id}},
    capabilities: caps, target: authorized.target});
  assert.equal(evidence.observedReceipt(id), null);
  const receipt = {decisionId: id, receipt: evidence.digest('accepted'), acceptedAt: new Date().toISOString()};
  evidence.receipt(signed(receipt));
  assert.deepEqual(evidence.observedReceipt(id), receipt);
  const other = resolveT3Selection(t3request(), caps).routingDecision.id;
  fs.copyFileSync(path.join(folder, 'receipts', id + '.json'), path.join(folder, 'receipts', other + '.json'));
  assert.throws(() => evidence.observedReceipt(other), /conflicts with its routing decision/);
});
