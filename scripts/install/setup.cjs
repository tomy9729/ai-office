'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {createHash, randomUUID} = require('node:crypto');
const {isDeepStrictEqual: equal} = require('node:util');
const {agentFiles, managedAgent, putFile, readExisting, registerHooks, settingsObject} = require('../install-portable-office.cjs');

const root = path.resolve(__dirname, '../..');
const entries = {codex: 'AGENTS.md', claude: 'CLAUDE.md', antigravity: 'GEMINI.md', 't3-code': 'AGENTS.md'};
const begin = '<!-- AI Office managed entry -->';
const end = '<!-- /AI Office managed entry -->';
const stateFile = '.ai-office-install/state.json';
const legacyCodexEntry = '- Main은 모든 채팅 시작 시 skill catalog에 있는 ai-office의 SKILL.md를 읽고 적용한다. 현재 설치 경로는 ~/.codex/skills/ai-office/SKILL.md다.';
const digest = text => createHash('sha256').update(text).digest('hex');
const json = value => JSON.stringify(value, null, 2) + '\n';
const parse = value => JSON.parse(value.replace(/^\uFEFF/, ''));
const own = (value, key) => Object.hasOwn(value, key);

function entryBlock(text) {
  const n = text.split(begin).length - 1;
  const m = text.split(end).length - 1;
  if (!n && !m) return null;
  if (n !== 1 || m !== 1 || text.indexOf(end) < text.indexOf(begin)) throw new Error('Conflict: malformed managed entry');
  return text.slice(text.indexOf(begin), text.indexOf(end) + end.length);
}

function setEntry(text, block) {
  const old = entryBlock(text);
  if (old) return text.replace(old, () => block ?? '');
  if (!block) return text;
  return text + (text && !text.endsWith('\n') ? '\n' : '') + block + '\n';
}

function legacyEntry(text) {
  const matches = text.split(/\r?\n/).filter(line => line === legacyCodexEntry);
  if (matches.length > 1) throw new Error('Conflict: duplicate legacy startup entries');
  return matches.length === 1 ? legacyCodexEntry : null;
}

function settings(text) {
  return settingsObject(text === undefined ? {} : parse(text), 'Host settings');
}

// Inspect only the integration handlers. Other events, matchers and neighboring hooks belong to the user.
function ownedHooks(host, value) {
  const scope = value[host === 'antigravity' ? 'ai-office' : 'hooks'];
  if (scope === undefined) return [];
  settingsObject(scope, 'Hook scope');
  const scripts = host === 'codex' ? ['spawn-model-guard.cjs', 'codex-stop-guard.cjs'] : ['portable-office-hook.cjs'];
  const found = [];
  for (const [event, groups] of Object.entries(scope)) {
    if (!Array.isArray(groups)) continue;
    for (const group of groups) {
      const handlers = Array.isArray(group?.hooks) ? group.hooks : [group];
      for (const handler of handlers) {
        if ([handler?.command, ...(Array.isArray(handler?.args) ? handler.args : [])]
          .some(part => typeof part === 'string' && scripts.some(script => part.includes(script)))) {
          found.push({event, matcher: group?.matcher ?? null, handler});
        }
      }
    }
  }
  return found.sort((a, b) => a.event.localeCompare(b.event));
}

function guardedPath(profile, relative) {
  const parts = relative.split('/');
  if (parts.some(part => !part || part === '.' || part === '..' || /[\\:]/.test(part))) throw new Error('Invalid installation path');
  let current = profile;
  for (const part of parts) {
    current = path.join(current, part);
    if (fs.lstatSync(current, {throwIfNoEntry: false})?.isSymbolicLink()) throw new Error('Conflict: linked installation target ' + current);
  }
  return current;
}

function desiredFiles(host, profile) {
  const core = path.join(root, 'skills', 'office-core', 'SKILL.md');
  const guide = path.join(root, 'hosts', host, 'HOST.md');
  const scripts = host === 't3-code' ? ['start-t3-office.ps1', 't3-office-preload.mjs']
    : host === 'codex' ? ['spawn-model-guard.cjs', 'codex-stop-guard.cjs'] : ['portable-office-hook.cjs'];
  for (const source of [core, guide, ...scripts.map(file => path.join(root, 'scripts', file))]) {
    if (!fs.statSync(source).isFile()) throw new Error('Missing installation source: ' + source);
  }
  const block = [begin, 'Main reads ' + JSON.stringify(core) + ' at session start.',
    'Host integration: ' + JSON.stringify(guide), end].join('\n');
  const files = [{relative: entries[host], kind: 'entry', value: block}];
  if (host === 't3-code') {
    const script = path.join(root, 'scripts', 'start-t3-office.ps1');
    const launcher = "param([string]$AppPath, [switch]$NoBrowser)\n" +
      "$ErrorActionPreference = 'Stop'\n& '" + script.replace(/'/g, "''") +
      "' -BaseDir $PSScriptRoot @PSBoundParameters\n";
    files.push({relative: 'start-ai-office.ps1', kind: 'file', value: launcher});
    return files;
  }
  const agents = path.join(profile, 'agents');
  for (const agent of agentFiles(host, agents)) {
    files.push({relative: 'agents/' + path.basename(agent.file), kind: 'file', value: agent.content});
  }
  const config = {};
  registerHooks(host, agents, config);
  files.push({relative: host === 'claude' ? 'settings.json' : 'hooks.json', kind: 'hooks', value: ownedHooks(host, config)});
  return files;
}

function observed(host, spec, raw) {
  if (spec.kind === 'entry') return entryBlock(raw?.content ?? '');
  if (spec.kind === 'hooks') return ownedHooks(host, settings(raw?.content));
  return raw ? digest(raw.content) : null;
}

function legacyState(host, profile) {
  // This snapshot is the role source from the last portable installer before profiles had a manifest.
  const roles = require('./legacy-portable-roles.json');
  const managed = {};
  let oldRoot;
  for (const [name, {description, instructions}] of Object.entries(roles)) {
    for (const model of host === 'antigravity' ? ['flash', 'pro'] : [null]) {
      const agent = model ? name + '-' + model : name;
      const relative = 'agents/' + agent + (host === 'codex' ? '.toml' : '.md');
      const file = guardedPath(profile, relative);
      const raw = readExisting(file)?.content;
      const content = raw?.replace(/\r\n/g, '\n');
      if (host === 'codex') {
        const original = 'name = ' + JSON.stringify(name) + '\ndescription = ' + JSON.stringify(description) +
          '\ndeveloper_instructions = """\n' + instructions + '\n"""\n';
        if (content !== original) throw new Error('Conflict: unverified legacy role ' + file);
        managed[relative] = digest(raw);
        continue;
      }
      const flags = model ? 'subagent: true\nmainAgent: false\nmodel: ' + model + '\n' : '';
      const prefix = managedAgent + 'name: ' + agent + '\ndescription: ' + JSON.stringify(description) + '\n' +
        flags + '---\n\n' + instructions + '\n\n배정된 역할과 과업만 수행하세요. 공통 운영 규칙은 ';
      const original = content?.startsWith(prefix) && /^`([^`]+)`와 `([^`]+)`를 참조하세요\.\n$/.exec(content.slice(prefix.length));
      if (!original || !path.isAbsolute(original[1])) throw new Error('Conflict: unverified legacy role ' + file);
      const checkout = path.dirname(original[1]);
      if (original[1] !== path.join(checkout, 'SKILL.md') || original[2] !== path.join(checkout, 'references') ||
          (oldRoot && oldRoot !== checkout)) throw new Error('Conflict: inconsistent legacy checkout in ' + file);
      oldRoot = checkout;
      managed[relative] = digest(raw);
    }
  }
  const relative = host === 'claude' ? 'settings.json' : 'hooks.json';
  const file = guardedPath(profile, relative);
  const actual = ownedHooks(host, settings(readExisting(file)?.content));
  const expected = {};
  registerHooks(host, path.join(profile, 'agents'), expected, {scriptsDir: oldRoot && path.join(oldRoot, 'scripts')});
  const hooks = ownedHooks(host, expected);
  const validHooks = host === 'codex' ? validLegacyCodexHook(actual, hooks[0]) : equal(actual, hooks);
  if (!validHooks) throw new Error('Conflict: unverified legacy hooks in ' + file);
  managed[relative] = actual;
  const entry = host === 'codex' ? readExisting(guardedPath(profile, entries[host]))?.content ?? '' : '';
  return {managed, legacyEntry: legacyEntry(entry)};
}

function validLegacyCodexHook(actual, expected) {
  if (actual.length !== 1) return false;
  const [{event, matcher, handler}] = actual;
  if (event !== expected.event || matcher !== expected.matcher || handler.type !== expected.handler.type) return false;
  if (Object.keys(handler).some(key => !['type', 'command', 'statusMessage', 'timeout'].includes(key))) return false;
  if (own(handler, 'statusMessage') && typeof handler.statusMessage !== 'string') return false;
  if (own(handler, 'timeout') && (!Number.isInteger(handler.timeout) || handler.timeout <= 0)) return false;
  const command = typeof handler.command === 'string' && /^node(?:\.exe)? (["'])([^"'\r\n]+)\1$/.exec(handler.command);
  const script = command?.[2];
  return !!script && path.isAbsolute(script) && path.basename(script) === 'spawn-model-guard.cjs' &&
    path.basename(path.dirname(script)) === 'scripts';
}

function changesFor(host, profile, specs, previous, action) {
  const changes = [];
  const managed = {};
  for (const spec of specs) {
    const file = guardedPath(profile, spec.relative);
    const before = readExisting(file);
    const actual = observed(host, spec, before);
    const tracked = previous && own(previous.managed, spec.relative);
    let wanted = spec.kind === 'file' ? digest(spec.value) : spec.value;
    if (tracked && host === 'codex' && spec.kind === 'hooks') {
      wanted = wanted.map(hook => {
        const prior = previous.managed[spec.relative].find(item => item.event === hook.event && item.matcher === hook.matcher);
        return {...hook, handler: {...prior?.handler, ...hook.handler}};
      });
    }
    managed[spec.relative] = wanted;
    if (tracked && !equal(actual, previous.managed[spec.relative])) throw new Error('Conflict: local change in ' + file);
    if (!tracked && (spec.kind === 'hooks' ? actual.length : actual !== null)) throw new Error('Conflict: unmanaged content in ' + file);
    if (equal(actual, wanted)) continue;
    if (action === 'doctor') throw new Error('Update required: ' + file);
    if (action === 'init' && previous) throw new Error('Update requires an explicit user request');
    let content = spec.value;
    if (spec.kind === 'entry') {
      const text = before?.content ?? '';
      content = previous?.legacyEntry
        ? text.split(/(\r?\n)/).map(part => part === previous.legacyEntry ? spec.value : part).join('')
        : setEntry(text, spec.value);
    }
    if (spec.kind === 'hooks') {
      const data = settings(before?.content);
      registerHooks(host, path.join(profile, 'agents'), data, {previous: actual});
      content = json(data);
    }
    changes.push({relative: spec.relative, before, after: {content, mode: before?.mode ?? 0o600}});
  }
  for (const [relative, expected] of Object.entries(previous?.managed ?? {})) {
    if (own(managed, relative)) continue;
    const kind = installedKind(host, relative);
    const file = guardedPath(profile, relative);
    const before = readExisting(file);
    if (kind !== 'file' || !equal(observed(host, {kind}, before), expected)) {
      throw new Error('Conflict: local change in ' + file);
    }
    if (action === 'doctor') throw new Error('Update required: ' + file);
    if (action === 'init') throw new Error('Update requires an explicit user request');
    changes.push({relative, before});
  }
  return {changes, managed};
}

function apply(profile, changes, verify) {
  const applied = [];
  try {
    for (const step of changes) {
      const file = guardedPath(profile, step.relative);
      fs.mkdirSync(path.dirname(file), {recursive: true, mode: 0o700});
      putFile(file, step.before, step.after);
      applied.push(step);
      if (readExisting(file)?.content !== step.after?.content) throw new Error('Verification failed: ' + file);
    }
    verify();
  } catch (error) {
    const failures = [];
    for (const step of applied.reverse()) {
      try {
        const file = guardedPath(profile, step.relative);
        putFile(file, step.after, step.before);
        if (readExisting(file)?.content !== step.before?.content) throw new Error('verification failed');
      } catch (undo) { failures.push(step.relative + ': ' + undo.message); }
    }
    if (failures.length) throw new Error(error.message + '\nRecovery required: ' + failures.join(', '));
    throw error;
  }
}

function installedKind(host, relative) {
  if (relative === entries[host]) return 'entry';
  if (host === 't3-code') return relative === 'start-ai-office.ps1' ? 'file' : undefined;
  if (relative === (host === 'claude' ? 'settings.json' : 'hooks.json')) return 'hooks';
  const role = /^agents\/office-[a-z][a-z-]*\.(md|toml)$/.exec(relative ?? '');
  if (role && role[1] === (host === 'codex' ? 'toml' : 'md')) return 'file';
}

function loadState(profile, host) {
  const file = readExisting(guardedPath(profile, stateFile));
  if (!file) return {};
  const value = parse(file.content);
  if (value?.version !== 1 || value.host !== host ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value.backup) ||
      !value.managed || typeof value.managed !== 'object' || Array.isArray(value.managed) ||
      Object.keys(value.managed).some(relative => !installedKind(host, relative))) {
    throw new Error('Invalid installation state for ' + host);
  }
  return {file, value};
}

function loadBackup(profile, host, current) {
  const relative = '.ai-office-install/' + current.value.backup + '.json';
  const file = readExisting(guardedPath(profile, relative));
  if (!file) throw new Error('Missing installation backup: ' + relative);
  const backup = parse(file.content);
  const validFile = value => value === undefined ||
    (typeof value?.content === 'string' && Number.isInteger(value.mode) && value.mode >= 0 && value.mode <= 0o777);
  if (backup?.version !== 1 || backup.host !== host || !Array.isArray(backup.changes) || !validFile(backup.state) ||
      backup.changes.some(step => !installedKind(host, step?.relative) || !validFile(step.before) ||
        !validFile(step.after) || (!step.before && !step.after)) ||
      new Set(backup.changes.map(step => step.relative)).size !== backup.changes.length) {
    throw new Error('Invalid installation backup: ' + relative);
  }
  return backup;
}

// Reverse changes to shared host files while retaining edits outside the managed entry or hook.
function rollbackValue(host, spec, step, actual) {
  if (actual?.content === step.after?.content) return step.before;
  if (!actual || spec.kind === 'file' || !equal(observed(host, spec, actual), observed(host, spec, step.after))) {
    throw new Error('Conflict: changed since backup: ' + step.relative);
  }
  if (spec.kind === 'entry') {
    const old = step.before?.content ?? '';
    const previousBlock = entryBlock(old);
    const legacy = host === 'codex' && !previousBlock &&
      !step.after.content.split(/\r?\n/).includes(legacyCodexEntry) && legacyEntry(old);
    if (legacy) {
      return {content: setEntry(actual.content, legacy), mode: actual.mode};
    }
    if (!previousBlock) {
      const appended = step.after.content.slice(old.length);
      const offset = actual.content.indexOf(appended);
      if (appended && offset >= 0) {
        const prefix = actual.content.slice(0, offset);
        const suffix = actual.content.slice(offset + appended.length);
        const separator = prefix && suffix && !prefix.endsWith('\n') && !/^\r?\n/.test(suffix) ? '\n' : '';
        return {content: prefix + separator + suffix, mode: actual.mode};
      }
    }
    return {content: setEntry(actual.content, previousBlock), mode: actual.mode};
  }
  const data = settings(actual.content);
  const original = settings(step.before?.content);
  const scope = host === 'antigravity' ? 'ai-office' : 'hooks';
  const before = ownedHooks(host, original);
  for (const {event, matcher, handler} of observed(host, spec, step.after)) {
    const groups = data[scope][event];
    for (const group of [...groups]) {
      if ((group.matcher ?? null) !== matcher) continue;
      const nested = Array.isArray(group.hooks);
      const list = nested ? group.hooks : groups;
      const index = list.findIndex(item => equal(item, handler));
      if (index < 0) continue;
      const previous = before.find(item => item.event === event && item.matcher === matcher);
      if (previous) list[index] = previous.handler;
      else list.splice(index, 1);
      if (nested && !list.length && Object.keys(group).every(key => ['hooks', 'matcher'].includes(key))) {
        groups.splice(groups.indexOf(group), 1);
      }
      break;
    }
    if (!groups.length && !own(original[scope] ?? {}, event)) delete data[scope][event];
  }
  if (!Object.keys(data[scope]).length && !own(original, scope)) delete data[scope];
  return {content: json(data), mode: actual.mode};
}

function rollback(profile, host, current) {
  const backup = loadBackup(profile, host, current);
  const changes = backup.changes.map(step => {
    const actual = readExisting(guardedPath(profile, step.relative));
    const after = rollbackValue(host, {kind: installedKind(host, step.relative)}, step, actual);
    return {relative: step.relative, before: actual, after};
  });
  changes.push({relative: stateFile, before: current.file, after: backup.state});
  apply(profile, changes, () => loadState(profile, host));
  return {action: 'rollback', host, profile, restored: changes.length - 1};
}

function setup(action, host, target, userRequested = false) {
  if (!own(entries, host) || !['init', 'doctor', 'update', 'migrate', 'rollback'].includes(action) || !target) {
    throw new Error('Usage: node scripts/install/setup.cjs <init|doctor|update|migrate|rollback> --host <codex|claude|antigravity|t3-code> --profile <directory> [--user-requested]');
  }
  if (['update', 'migrate'].includes(action) && !userRequested) throw new Error(action + ' requires --user-requested');
  if (action === 'migrate' && host === 't3-code') {
    throw new Error('migrate is available for legacy Codex, Claude and Antigravity profiles');
  }
  const targetPath = path.resolve(target);
  if (action === 'init') fs.mkdirSync(targetPath, {recursive: true, mode: 0o700});
  if (fs.lstatSync(targetPath).isSymbolicLink()) throw new Error('Conflict: linked installation profile ' + targetPath);
  const profile = fs.realpathSync.native(targetPath);
  const meta = guardedPath(profile, '.ai-office-install');
  if (action === 'init' || action === 'migrate') fs.mkdirSync(meta, {recursive: true, mode: 0o700});
  const lock = guardedPath(profile, '.ai-office-install/install.lock');
  if (action === 'doctor' && fs.existsSync(lock)) throw new Error('Installation is locked: ' + lock);
  const handle = action === 'doctor' ? undefined : fs.openSync(lock, 'wx', 0o600);
  try {
    const current = loadState(profile, host);
    if (action === 'migrate' && current.value) throw new Error('Profile is already initialized: ' + profile);
    if (!['init', 'migrate'].includes(action) && !current.value) throw new Error('Profile is not initialized: ' + profile);
    if (action === 'rollback') return rollback(profile, host, current);
    if (current.value) loadBackup(profile, host, current);
    const specs = desiredFiles(host, profile);
    const previous = action === 'migrate' ? legacyState(host, profile) : current.value;
    const {changes, managed} = changesFor(host, profile, specs, previous, action);
    if (action === 'doctor' || (current.value && !changes.length)) return {action, host, profile, changed: 0};
    const id = randomUUID();
    const snapshot = {version: 1, host, state: current.file, changes};
    const manifest = {version: 1, host, backup: id, managed};
    const backupName = '.ai-office-install/' + id + '.json';
    const plan = [{relative: backupName, after: {content: json(snapshot), mode: 0o600}}, ...changes,
      {relative: stateFile, before: current.file, after: {content: json(manifest), mode: 0o600}}];
    apply(profile, plan, () => changesFor(host, profile, specs, loadState(profile, host).value, 'doctor'));
    return {action, host, profile, changed: changes.length, backup: backupName};
  } finally {
    if (handle !== undefined) { fs.closeSync(handle); fs.unlinkSync(lock); }
  }
}

if (require.main === module) {
  try {
    const [action, ...args] = process.argv.slice(2);
    const options = require('node:util').parseArgs({args, options: {
      host: {type: 'string'}, profile: {type: 'string'}, 'user-requested': {type: 'boolean'},
    }}).values;
    console.log(JSON.stringify(setup(action, options.host, options.profile, options['user-requested'])));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = {setup};
