'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {createHash, randomUUID, verify} = require('node:crypto');

const hashPattern = /^[a-f0-9]{64}$/;
const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const token = value => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,127}$/.test(value);
const canonical = value => Array.isArray(value) ? value.map(canonical) : object(value)
  ? Object.fromEntries(Object.keys(value).sort().filter(key => value[key] !== undefined).map(key => [key, canonical(value[key])]))
  : value;
const digest = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');

function ensure(condition, message) {
  if (!condition) throw new Error(message);
}

function read(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
}

function root() {
  const directory = process.env.AI_OFFICE_ROUTING_STATE_DIRECTORY;
  ensure(!directory || path.isAbsolute(directory), 'Routing state directory must be an absolute path');
  return directory;
}

function event(kind, id) {
  const directory = root();
  ensure(directory && hashPattern.test(id), 'Routing event requires a configured store and valid event ID');
  try {
    return read(path.join(directory, kind, id + '.json'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
}

function publish(kind, id, value) {
  const directory = root();
  ensure(directory && hashPattern.test(id), 'Routing event requires a configured store and valid event ID');
  const folder = path.join(directory, kind);
  fs.mkdirSync(folder, {recursive: true, mode: 0o700});
  const temporary = path.join(folder, randomUUID() + '.tmp');
  const file = path.join(folder, id + '.json');
  const fd = fs.openSync(temporary, 'wx', 0o600);
  try {
    try {
      fs.writeFileSync(fd, JSON.stringify(value) + '\n');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    // Link an already complete file without replacing a concurrent writer.
    try {
      fs.linkSync(temporary, file);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    return read(file);
  } finally {
    fs.unlinkSync(temporary);
  }
}

function events(kind) {
  const directory = root();
  if (!directory) return [];
  let files;
  try {
    files = fs.readdirSync(path.join(directory, kind)).sort();
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return [];
  }
  return files.filter(name => name.endsWith('.json') && hashPattern.test(name.slice(0, -5)))
    .map(name => event(kind, name.slice(0, -5)));
}

function decision(id) {
  const value = event('decisions', id);
  ensure(value?.id === id && value.version === 'adaptive-routing-v1' &&
    value.integrity === digest({...value, integrity: undefined}), 'Missing or invalid routing decision');
  return value;
}

function stage(id, name) {
  ensure(['guard', 'dispatchClaim'].includes(name), 'Unsupported routing stage');
  decision(id);
  return publish(name, id, {id, at: new Date().toISOString()});
}

function recordGuard(id, mode) {
  try {
    stage(id, 'guard');
    return true;
  } catch (error) {
    if (mode !== 'shadow') throw error;
    return false;
  }
}

function claim(id) {
  decision(id);
  ensure(!event('outcomes', id), 'Dispatch for this attempt already has a recorded outcome');
  const nonce = randomUUID();
  ensure(publish('dispatchClaim', id, {id, nonce, at: new Date().toISOString()}).nonce === nonce,
    'Dispatch for this attempt is already claimed; reconcile the host receipt before retrying');
}

function trusted(input) {
  const filename = process.env.AI_OFFICE_ROUTING_EVIDENCE_PUBLIC_KEY;
  ensure(filename && path.isAbsolute(filename), 'Routing evidence requires an operator public key path');
  const {signature, ...payload} = input;
  ensure(typeof signature === 'string' && /^[A-Za-z0-9+/]{86}==$/.test(signature) &&
    verify(null, Buffer.from(digest(payload), 'ascii'), fs.readFileSync(filename), Buffer.from(signature, 'base64')),
  'Invalid operator evidence signature');
  return payload;
}

function authenticatedReceipt(input, id) {
  ensure(object(input) && Object.keys(input).every(key => ['decisionId', 'receipt', 'acceptedAt', 'signature'].includes(key)) &&
    typeof input.receipt === 'string' && hashPattern.test(input.receipt), 'Invalid host receipt evidence');
  const payload = trusted(input);
  ensure(payload.decisionId === id && decision(id).authorized, 'Host receipt conflicts with its routing decision');
  const guard = event('guard', id);
  const at = Date.parse(input.acceptedAt);
  ensure(guard?.id === id && Number.isFinite(at) && at >= Date.parse(guard.at) && at <= Date.now(), 'Invalid receipt acceptance time');
  return payload;
}

function observedReceipt(id) {
  const input = event('receipts', id);
  if (!input) return null;
  const payload = authenticatedReceipt(input, id);
  ensure(event('receiptBindings', payload.receipt)?.id === id, 'Host receipt binding conflicts with its routing decision');
  return payload;
}

function receipt(input) {
  const {decisionId: id} = authenticatedReceipt(input, input?.decisionId);
  ensure(publish('receiptBindings', input.receipt, {id}).id === id,
    'This host receipt belongs to another attempt');
  const saved = publish('receipts', id, input);
  ensure(digest(saved) === digest(input), 'This attempt already has different receipt evidence');
  return saved;
}

const qualityWeights = {requirements: 25, artifact: 25, review: 15, tests: 15, rework: 10};
const sources = new Set(['host-receipt', 'independent-review', 'test-executor', 'user-acceptance', 'operator-verification']);
const states = new Set(['verified_success', 'quality_failure', 'infrastructure_failure', 'unevaluable']);

function outcome(input) {
  ensure(object(input) && Object.keys(input).every(key => [
    'decisionId', 'source', 'receipt', 'references', 'state', 'executionState', 'checks', 'actualProfileId', 'completedAt', 'signature',
  ].includes(key)) && sources.has(input.source) && states.has(input.state) &&
    hashPattern.test(input.receipt) && Array.isArray(input.references) && input.references.length > 0 &&
    input.references.every(item => typeof item === 'string' && hashPattern.test(item)), 'Invalid outcome evidence');
  trusted(input);
  ensure(['before_start', 'partial', 'unknown', 'completed'].includes(input.executionState) &&
    (input.executionState !== 'before_start' || input.actualProfileId === null), 'Invalid observed execution state');
  const selected = decision(input.decisionId);
  ensure(selected.authorized && (selected.authorized.profileId === input.actualProfileId ||
    input.actualProfileId === null && ['infrastructure_failure', 'unevaluable'].includes(input.state)),
  'The observed profile must match the authorized execution profile');
  const guard = event('guard', selected.id);
  ensure(guard || input.executionState === 'before_start', 'Outcome requires a recorded guard pass');
  const now = Date.now();
  const at = Date.parse(input.completedAt);
  ensure(Number.isFinite(at) && at >= Date.parse(guard?.at ?? selected.at) && at <= now, 'Invalid completion time');
  const checks = input.checks ?? {};
  ensure(object(checks) && Object.entries(checks).every(([key, value]) =>
    Object.hasOwn(qualityWeights, key) && Number.isFinite(value) && value >= 0 && value <= 1), 'Invalid quality metrics');
  const isQuality = ['verified_success', 'quality_failure'].includes(input.state);
  if (isQuality) {
    const accepted = observedReceipt(selected.id);
    ensure(input.source !== 'host-receipt' && Object.keys(checks).length && input.executionState === 'completed' &&
      accepted?.receipt === input.receipt && at >= Date.parse(accepted.acceptedAt),
    'Verified quality requires an accepted host receipt, confirmed completion and independent checks');
    if (input.state === 'verified_success') {
      ensure(selected.task.verification.length && selected.task.verification.every(key => checks[key] === 1),
        'Verified success requires every specified verification check to pass');
    } else {
      ensure(Object.values(checks).some(value => value < 1), 'Quality failure requires a failed quality check');
    }
  }
  const sampleWeight = Object.keys(checks).reduce((sum, key) => sum + qualityWeights[key], 0);
  const score = isQuality ? Object.entries(checks).reduce((sum, [key, value]) =>
    sum + qualityWeights[key] * value, 0) / sampleWeight : null;
  const record = {decisionId: selected.id, assignmentId: selected.assignmentId, attempt: selected.attempt,
    receipt: input.receipt, source: input.source, references: [...new Set(input.references)].sort(), state: input.state,
    at: new Date(at).toISOString(), executionState: input.executionState, evidence: input, score, confidence: isQuality ? Math.min(1, sampleWeight / 40) : null,
    profile: input.actualProfileId ? selected.authorized : null, task: selected.task};
  if (input.executionState === 'before_start') {
    publish('dispatchClaim', selected.id, {id: selected.id, at: new Date().toISOString(), cancelled: true});
  }
  const persisted = publish('outcomes', selected.id, {...record, integrity: digest(record)});
  ensure(persisted.integrity === digest(record), 'This attempt already has different outcome evidence');
  return persisted;
}

function observedOutcome(id) {
  const item = event('outcomes', id);
  if (!item) return null;
  const {integrity, ...record} = item;
  ensure(integrity === digest(record) && record.decisionId === id, 'Corrupt routing outcome; restore the original evidence');
  const signed = trusted(item.evidence);
  const selected = decision(id);
  ensure(signed.decisionId === id && signed.state === item.state && signed.executionState === item.executionState &&
    signed.source === item.source && signed.receipt === item.receipt && Date.parse(signed.completedAt) === Date.parse(item.at) &&
    item.assignmentId === selected.assignmentId && item.attempt === selected.attempt &&
    digest(item.task) === digest(selected.task) &&
    (signed.actualProfileId === null ? item.profile === null :
      signed.actualProfileId === item.profile?.profileId && digest(item.profile) === digest(selected.authorized)),
  'Outcome conflicts with authenticated evidence or authorized execution profile');
  const checks = signed.checks ?? {};
  const verified = ['verified_success', 'quality_failure'].includes(signed.state);
  const mass = Object.keys(checks).reduce((sum, key) => sum + qualityWeights[key], 0);
  ensure(item.score === (verified ? Object.entries(checks).reduce((sum, [key, value]) =>
    sum + qualityWeights[key] * value, 0) / mass : null) &&
    item.confidence === (verified ? Math.min(1, mass / 40) : null), 'Invalid derived outcome score');
  return item;
}

function history() {
  const assignments = new Map();
  const receipts = new Map();
  for (const item of events('outcomes')) {
    observedOutcome(item.decisionId);
    if (item.score === null) continue;
    if (receipts.has(item.receipt) && receipts.get(item.receipt) !== item.assignmentId) {
      throw new Error('A verified receipt belongs to more than one assignment');
    }
    receipts.set(item.receipt, item.assignmentId);
    const prior = assignments.get(item.assignmentId);
    // Evaluate at most one quality result per assignment while retaining every attempt.
    if (!prior || item.attempt < prior.attempt) assignments.set(item.assignmentId, item);
  }
  return [...assignments.values()].sort((a, b) => a.decisionId.localeCompare(b.decisionId));
}

module.exports = {object, token, canonical, digest, ensure, read, root, event, events, publish, decision, stage, claim,
  recordGuard, receipt, observedReceipt, outcome, observedOutcome, history, hashPattern, uuidPattern};
