'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {createHash, randomUUID} = require('node:crypto');
const {isDeepStrictEqual} = require('node:util');
const {assert, nonEmpty} = require('./input.cjs');

const schemaVersion = 1;
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const exists = file => fs.existsSync(file);

function withRun(runId, operation) {
  assert(nonEmpty(runId) && runId.length <= 256, 'runId must be a non-empty string of at most 256 characters');
  const root = process.env.AI_OFFICE_RUN_STATE_DIRECTORY || path.join(os.homedir(), '.ai-office', 'runs');
  assert(path.isAbsolute(root), 'Run state directory must be an absolute path');
  const directory = path.join(root, digest(runId));
  fs.mkdirSync(directory, {recursive: true, mode: 0o700});
  const lock = path.join(directory, '.lock');
  const deadline = Date.now() + 5000;
  while (true) {
    try { fs.mkdirSync(lock, {mode: 0o700}); break; } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      if (Date.now() >= deadline) throw new Error('Run state is locked at ' + lock +
        '; inspect owner.json and remove this lock only after verifying the writer exited');
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    }
  }
  // shortcut: interrupted writers leave a lock, recover it manually after verifying the owner exited.
  const owner = path.join(lock, 'owner.json');
  try {
    fs.writeFileSync(owner, JSON.stringify({pid: process.pid, host: os.hostname()}), {mode: 0o600});
    return operation(directory);
  } finally {
    if (exists(owner)) fs.unlinkSync(owner);
    fs.rmdirSync(lock);
  }
}

function publish(file, value) {
  fs.mkdirSync(path.dirname(file), {recursive: true, mode: 0o700});
  const temporary = path.join(path.dirname(file), randomUUID() + '.tmp');
  const fd = fs.openSync(temporary, 'wx', 0o600);
  try {
    try { fs.writeFileSync(fd, JSON.stringify(value) + '\n'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    try { fs.linkSync(temporary, file); } catch (error) { if (error.code !== 'EEXIST') throw error; }
    const saved = read(file);
    assert(isDeepStrictEqual(saved, value), 'An immutable run record already has different contents');
    return saved;
  } finally { fs.unlinkSync(temporary); }
}

function intent(result) {
  return {schemaVersion, runId: result.runId, taskStages: [...result.request.taskStages].sort(),
    mode: result.mode, ticketRequired: result.ticketRequired,
    gates: result.gates.map(({id, role, minimum, version, prerequisites, independentOf, checks}) =>
      ({id, role, minimum: minimum ?? null, version: version ?? null, prerequisites: prerequisites ?? [],
        independentOf: independentOf ?? null, checks: checks ?? []}))};
}

function versions(directory) {
  const folder = path.join(directory, 'versions');
  if (!exists(folder)) return [];
  const rows = fs.readdirSync(folder).filter(name => /^\d{8}\.json$/.test(name)).sort().map(name => read(path.join(folder, name)));
  for (const [index, row] of rows.entries()) {
    assert(row?.schemaVersion === schemaVersion && ['planVersion', 'workVersion'].every(key =>
      row[key] === null || nonEmpty(row[key])), 'Invalid run version history');
    for (const key of ['planVersion', 'workVersion']) {
      const previous = rows[index - 1]?.[key];
      assert(!previous || row[key], 'Invalid run version history');
      assert(!row[key] || row[key] === previous || !rows.slice(0, index).some(item => item[key] === row[key]),
        'Invalid run version history');
    }
  }
  return rows;
}

function activate(directory, result) {
  const file = path.join(directory, 'intent.json');
  publish(file, intent(result));
  const history = versions(directory);
  const next = {schemaVersion, planVersion: result.planVersion, workVersion: result.workVersion};
  const current = history.at(-1);
  for (const key of ['planVersion', 'workVersion']) {
    assert(!current?.[key] || next[key], 'A recorded run version cannot be removed');
    assert(!next[key] || next[key] === current?.[key] || !history.some(item => item[key] === next[key]),
      'A recorded run version cannot be reactivated');
  }
  if (!current || !isDeepStrictEqual(current, next)) {
    publish(path.join(directory, 'versions', String(history.length + 1).padStart(8, '0') + '.json'), next);
  }
}

function verify(directory, result) {
  const file = path.join(directory, 'intent.json');
  assert(exists(file) && isDeepStrictEqual(read(file), intent(result)), 'Run must be planned with its original required gates and taskStages');
  const current = versions(directory).at(-1);
  assert(current && current.planVersion === result.planVersion && current.workVersion === result.workVersion,
    'Run requires the current planVersion and workVersion');
}

const manifestFile = (directory, stage, version) => path.join(directory, 'tasks', digest([stage, version]) + '.json');
function manifest(directory, stage, version) {
  const file = manifestFile(directory, stage, version);
  if (!exists(file)) return null;
  const value = read(file);
  assert(value?.schemaVersion === schemaVersion && value.stage === stage && value.version === version &&
    Array.isArray(value.taskIds) && value.taskIds.length > 0 && value.taskIds.every(id => nonEmpty(id) && id.length <= 256) &&
    new Set(value.taskIds).size === value.taskIds.length, 'Invalid task manifest');
  return value;
}
function register(directory, stage, version, taskIds) {
  return publish(manifestFile(directory, stage, version), {schemaVersion, stage, version, taskIds});
}
const attemptDirectory = (directory, stage, version, taskId) =>
  path.join(directory, 'attempts', digest([stage, version, taskId]));
function attempts(directory, stage, version, taskId) {
  const folder = attemptDirectory(directory, stage, version, taskId);
  if (!exists(folder)) return [];
  const rows = fs.readdirSync(folder).filter(name => /^\d{8}\.json$/.test(name)).sort().map(name => read(path.join(folder, name)));
  assert(rows.every((row, index) => row?.schemaVersion === schemaVersion && row.stage === stage && row.version === version &&
    row.taskId === taskId && row.attempt === index + 1 && nonEmpty(row.role) && /^T[1-5]$/.test(row.tier) &&
    nonEmpty(row.model) && nonEmpty(row.agentId) && nonEmpty(row.receiptId) && row.receiptId.length <= 256 &&
    (row.assignmentId === undefined || nonEmpty(row.assignmentId))),
  'Invalid task attempt history');
  for (const row of rows) {
    const binding = path.join(directory, 'receipt-bindings', digest(row.receiptId) + '.json');
    assert(exists(binding) && isDeepStrictEqual(read(binding),
      {schemaVersion, stage, version, taskId, attempt: row.attempt, receiptId: row.receiptId}), 'Invalid host receipt binding');
  }
  for (const row of rows.filter(item => item.assignmentId !== undefined)) {
    const binding = path.join(directory, 'assignment-bindings', digest(row.assignmentId) + '.json');
    assert(exists(binding) && isDeepStrictEqual(read(binding),
      {schemaVersion, stage, version, taskId, assignmentId: row.assignmentId}), 'Invalid task assignment binding');
  }
  return rows;
}
function receipt(directory, stage, version, assignment) {
  const {taskId, attempt, role, tier, model, receipt: hostReceipt, assignmentId} = assignment;
  assert(Number.isInteger(attempt) && attempt >= 1 && attempt <= 99999999, 'attempt must be a positive consecutive integer');
  assert(assignmentId === undefined || nonEmpty(assignmentId), 'assignmentId must be a non-empty string');
  assert(nonEmpty(hostReceipt.receiptId) && hostReceipt.receiptId.length <= 256, 'Host receipt requires a receiptId');
  const previous = attempts(directory, stage, version, taskId);
  assert(attempt <= previous.length + 1, 'Task attempts must be registered consecutively');
  const value = {schemaVersion, stage, version, taskId, attempt, role, tier, model, agentId: hostReceipt.agentId,
    receiptId: hostReceipt.receiptId, ...(assignmentId !== undefined && {assignmentId})};
  const attemptFile = path.join(attemptDirectory(directory, stage, version, taskId), String(attempt).padStart(8, '0') + '.json');
  const bindings = [
    [path.join(directory, 'receipt-bindings', digest(hostReceipt.receiptId) + '.json'),
      {schemaVersion, stage, version, taskId, attempt, receiptId: hostReceipt.receiptId}],
    ...(assignmentId === undefined ? [] : [[path.join(directory, 'assignment-bindings', digest(assignmentId) + '.json'),
      {schemaVersion, stage, version, taskId, assignmentId}]]),
  ];
  for (const [file, record] of [[attemptFile, value], ...bindings]) {
    assert(!exists(file) || isDeepStrictEqual(read(file), record), 'An immutable run record already has different contents');
  }
  for (const [file, record] of bindings) publish(file, record);
  return publish(attemptFile, value);
}

function fingerprint(directory) {
  assert(exists(path.join(directory, 'intent.json')) && versions(directory).length > 0, 'Run state is incomplete');
  const files = [];
  const visit = relative => {
    const location = path.join(directory, relative);
    if (!exists(location)) return;
    const entry = fs.lstatSync(location);
    assert(!entry.isSymbolicLink(), 'Invalid run state entry');
    if (entry.isDirectory()) {
      for (const name of fs.readdirSync(location).sort()) visit(path.join(relative, name));
    } else if (relative.endsWith('.json')) {
      files.push([relative.split(path.sep).join('/'), read(location)]);
    }
  };
  for (const name of ['intent.json', 'versions', 'tasks', 'attempts', 'assignment-bindings', 'receipt-bindings']) visit(name);
  return digest(files);
}

module.exports = {schemaVersion, withRun, activate, verify, manifest, register, attempts, receipt, fingerprint};
