'use strict';

const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const installer = path.join(__dirname, 'install-portable-office.cjs');
const hook = path.join(__dirname, 'portable-office-hook.cjs');
const roleDir = path.join(__dirname, '../roles');
const roles = fs.readdirSync(roleDir).filter(file => file.endsWith('.md') && file !== 'common.md');
const {taskName} = require('./spawn-task-selection.cjs');
const prompt = 'AI Office task: explorer_find_file__ao_find_file_or_code\nFind the fixture.';
const env = {...process.env};
for (const name of [
  'CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS', 'CLAUDE_CODE_SUBAGENT_MODEL_FORCE', 'CLAUDE_CODE_EFFORT_LEVEL',
  'T3CODE_THREAD_ID', 'T3CODE_CLI_PATH', 'T3CODE_DESKTOP_HOST_SCOPE',
]) {
  delete env[name];
}

function run(script, args, input, extraEnv = {}) {
  const result = spawnSync(process.execPath, [script, ...args], {input, encoding: 'utf8', env: {...env, ...extraEnv}});
  assert.ifError(result.error);
  return result;
}

function fixture(t, platform) {
  const cache = path.join(__dirname, '../.cache');
  fs.mkdirSync(cache, {recursive: true});
  const dir = fs.mkdtempSync(path.join(cache, 'ai office fixture '));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const agents = path.join(dir, 'agents');
  const settings = path.join(dir, platform === 'claude' ? 'settings.json' : 'hooks.json');
  const unrelated = platform === 'claude'
    ? {env: {OTHER_SETTING: 'keep'}, hooks: {SessionStart: [{hooks: [{type: 'command', command: 'other'}]}]}}
    : {'another-group': {enabled: false}};
  fs.writeFileSync(settings, JSON.stringify(unrelated));
  const install = () => run(installer, [platform, dir]);
  let installed = install();
  assert.equal(installed.status, 0, installed.stderr);
  const first = fs.readFileSync(settings, 'utf8');
  installed = install();
  assert.equal(installed.status, 0, installed.stderr);
  assert.equal(fs.readFileSync(settings, 'utf8'), first);

  const config = JSON.parse(first);
  const suffixes = platform === 'claude' ? [''] : ['-flash', '-pro'];
  assert.equal(fs.readdirSync(agents).length, roles.length * suffixes.length);
  for (const file of roles) {
    const body = fs.readFileSync(path.join(roleDir, file), 'utf8').replace(/\r\n/g, '\n').split('\n\n').slice(2).join('\n\n').trim();
    for (const suffix of suffixes) {
      const written = fs.readFileSync(path.join(agents, 'office-' + file.replace('.md', suffix + '.md')), 'utf8');
      assert.ok(written.includes(body), file);
    }
  }
  const emit = (event, extraEnv) => {
    const result = run(hook, [platform, agents], JSON.stringify(event), extraEnv);
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  return {agents, config, emit, install, settings, unrelated};
}

test('Claude installer preserves settings and startup and checks the requested model and effort', t => {
  const {config, emit, agents, install, settings, unrelated} = fixture(t, 'claude');
  for (const role of ['planner']) {
    const name = `office-${role}`;
    const definition = fs.readFileSync(path.join(agents, `${name}.md`), 'utf8');
    assert.ok(definition.includes(`\nname: ${name}\n`));
    assert.match(definition, /\ndescription: "[^\n]+"\n---\n/);
  }
  assert.deepEqual(config.env, unrelated.env);
  assert.deepEqual(config.hooks.SessionStart[0], unrelated.hooks.SessionStart[0]);
  const handler = config.hooks.SessionStart[1].hooks[0];
  assert.deepEqual(handler.args, [hook, 'claude', agents]);
  assert.equal(config.hooks.PreToolUse.length, 1);
  const result = run(handler.args[0], handler.args.slice(1), JSON.stringify({hook_event_name: 'SessionStart'}));
  assert.equal(result.status, 0, result.stderr);
  assert.match(JSON.parse(result.stdout).hookSpecificOutput.additionalContext, /SKILL\.md.*\n[\s\S]*보고자/);
  const delegate = (overrides = {}) => emit({
    hook_event_name: 'PreToolUse', tool_name: 'Agent',
    tool_input: {subagent_type: 'office-explorer', model: 'sonnet', effort: 'medium', prompt, ...overrides},
  });
  assert.deepEqual(delegate(), {});
  for (const overrides of [{model: 'opus'}, {effort: 'high'}, {effort: null}, {prompt: 'Missing task type'}]) {
    assert.equal(delegate(overrides).hookSpecificOutput.permissionDecision, 'deny');
  }
  assert.equal(delegate({subagent_type: 'general-purpose'}).hookSpecificOutput.permissionDecision, 'deny');
  assert.deepEqual(delegate({subagent_type: 'Explore', prompt: 'Unrelated call'}), {});
  assert.deepEqual(delegate({subagent_type: 'office-product-assistant', prompt: 'Unrelated call'}), {});
  const workspaceRoles = path.join(agents, '..', 'workspace', '.claude', 'agents');
  fs.mkdirSync(workspaceRoles, {recursive: true});
  fs.writeFileSync(path.join(workspaceRoles, 'office-explorer.md'), 'local override');
  const shadowed = emit({
    hook_event_name: 'PreToolUse', tool_name: 'Agent', cwd: path.join(workspaceRoles, '../..'),
    tool_input: {subagent_type: 'office-explorer', model: 'sonnet', effort: 'medium', prompt},
  });
  assert.match(shadowed.hookSpecificOutput.permissionDecisionReason, /shadows the installed AI Office role/);

  const unmanaged = path.join(agents, 'office-explorer.md');
  fs.writeFileSync(unmanaged, 'user-owned');
  const previous = fs.readFileSync(settings, 'utf8');
  const failed = install();
  assert.notEqual(failed.status, 0);
  assert.match(failed.stderr, /conflict/i);
  assert.equal(fs.readFileSync(unmanaged, 'utf8'), 'user-owned');
  assert.equal(fs.readFileSync(settings, 'utf8'), previous);
});

test('Antigravity startup and registered role models share the task policy', t => {
  const {config, emit, agents, unrelated} = fixture(t, 'antigravity');
  for (const role of ['planner']) {
    for (const model of ['flash', 'pro']) {
      const name = `office-${role}-${model}`;
      const definition = fs.readFileSync(path.join(agents, `${name}.md`), 'utf8');
      assert.ok(definition.includes(`\nname: ${name}\n`));
      assert.ok(definition.includes(`\nsubagent: true\nmainAgent: false\nmodel: ${model}\n---\n`));
    }
  }
  assert.deepEqual(config['another-group'], unrelated['another-group']);
  assert.equal(config['ai-office'].SessionStart.length, 1);
  assert.equal(config['ai-office'].PreToolUse.length, 1);
  const startup = spawnSync(config['ai-office'].SessionStart[0].command, {
    shell: true, input: '{"hookEventName":"SessionStart"}', encoding: 'utf8', env,
  });
  assert.ifError(startup.error);
  assert.equal(startup.status, 0, startup.stderr);
  assert.match(JSON.parse(startup.stdout).injectSteps[0].systemMessage.systemMessage, /SKILL\.md.*\n[\s\S]*보고자/);
  const delegate = (...specs) => emit({
    hookEventName: 'PreToolUse',
    toolCall: {name: 'invoke_subagent', args: {Subagents: specs}},
  });
  const spec = {TypeName: 'office-explorer-flash', Prompt: prompt, Role: 'Explorer'};
  assert.equal(delegate(spec).decision, 'allow');
  const delegateSingle = spec => emit({
    hookEventName: 'PreToolUse', toolCall: {name: 'invoke_subagent', args: spec},
  });
  assert.equal(delegateSingle(spec).decision, 'allow');
  assert.equal(delegateSingle({...spec, TypeName: 'office-explorer-pro'}).decision, 'deny');
  const workspaceRoles = path.join(agents, '..', 'workspace', '.agents', 'agents');
  fs.mkdirSync(workspaceRoles, {recursive: true});
  fs.writeFileSync(path.join(workspaceRoles, spec.TypeName + '.md'), 'local override');
  const shadowed = emit({
    hookEventName: 'PreToolUse', cwd: path.join(workspaceRoles, '../..'),
    toolCall: {name: 'invoke_subagent', args: {Subagents: [spec]}},
  });
  assert.match(shadowed.reason, /shadows the installed AI Office role/);
  assert.equal(delegate({TypeName: 'research', Prompt: 'Unrelated call'}).decision, 'allow');
  assert.equal(delegate({TypeName: 'office-product-assistant', Prompt: 'Unrelated call'}).decision, 'allow');
  assert.equal(delegate({...spec, TypeName: 'research'}).decision, 'deny');
  assert.equal(delegate(spec, {...spec, TypeName: 'office-explorer-pro'}).decision, 'deny');
  const exception = taskName('explorer_find_file', {
    taskType: 'find_file_or_code', userOverride: {model: 'pro', evidence: 'explicit_request'},
  });
  assert.equal(delegate({...spec, TypeName: 'office-explorer-pro', Prompt: 'AI Office task: ' + exception}).decision, 'allow');
  const definition = path.join(agents, spec.TypeName + '.md');
  fs.writeFileSync(definition, fs.readFileSync(definition, 'utf8').replace('model: flash', 'model: pro'));
  assert.match(delegate(spec).reason, /must declare model: flash/);
});

test('Claude in T3 routes AI Office through delegate_task and permits unrelated native assignments', t => {
  const {emit} = fixture(t, 'claude');
  const t3Env = {T3CODE_THREAD_ID: 'fixture-thread'};
  const {additionalContext} = emit({hook_event_name: 'SessionStart'}, t3Env).hookSpecificOutput;
  assert.match(additionalContext, /SKILL\.md.*\n[\s\S]*보고자/);
  assert.match(additionalContext, /delegate_task.*orchestrator_capabilities/s);
  assert.match(additionalContext, /t3-model-selection\.cjs/);
  assert.match(additionalContext, /AI Office delegation:.*"taskType":"run_tests","routing":\{"policyVersion":2,"role":"TestExecutor","assignmentId":"[0-9a-f-]{36}"/);
  assert.doesNotMatch(additionalContext, /`Agent`|--runtime=claude|sonnet\/medium/);
  const delegate = (subagent_type, prompt, tool_name = 'Agent') => emit({
    hook_event_name: 'PreToolUse', tool_name, tool_input: {subagent_type, prompt},
  }, t3Env);
  assert.match(delegate('office-explorer', 'Find the fixture.').hookSpecificOutput.permissionDecisionReason, /delegate_task/);
  assert.match(delegate('Explore', prompt, 'Task').hookSpecificOutput.permissionDecisionReason, /delegate_task/);
  assert.deepEqual(delegate('office-product-assistant', 'Unrelated call'), {});
});

test('Antigravity in T3 routes AI Office through delegate_task and permits unrelated native assignments', t => {
  const {emit} = fixture(t, 'antigravity');
  const t3Env = {T3CODE_THREAD_ID: 'fixture-thread'};
  const {systemMessage} = emit({hookEventName: 'SessionStart'}, t3Env).injectSteps[0].systemMessage;
  assert.match(systemMessage, /SKILL\.md.*\n[\s\S]*보고자/);
  assert.match(systemMessage, /delegate_task.*orchestrator_capabilities/s);
  assert.match(systemMessage, /t3-model-selection\.cjs/);
  assert.match(systemMessage, /AI Office delegation:.*"taskType":"run_tests","routing":\{"policyVersion":2,"role":"TestExecutor","assignmentId":"[0-9a-f-]{36}"/);
  assert.doesNotMatch(systemMessage, /invoke_subagent|--runtime=antigravity|T1 flash/);
  const delegate = (...specs) => emit({
    hookEventName: 'PreToolUse', toolCall: {name: 'invoke_subagent', args: {Subagents: specs}},
  }, t3Env);
  const unrelated = {TypeName: 'office-product-assistant', Prompt: 'Unrelated call'};
  for (const office of [{TypeName: 'office-explorer-flash'}, {TypeName: 'office-explorer'}, {TypeName: 'research', Prompt: prompt}]) {
    assert.match(delegate(unrelated, office).reason, /delegate_task/);
  }
  assert.deepEqual(delegate(unrelated), {decision: 'allow'});
});

test('model policy CLI selects the portable inventory and encodes provider-specific exceptions', t => {
  const {agents} = fixture(t, 'antigravity');
  const selection = path.join(agents, 'selection.json');
  const cli = path.join(__dirname, 'model-selection.cjs');
  fs.writeFileSync(selection, JSON.stringify({taskType: 'find_file_or_code', userOverride: {model: 'pro', evidence: 'explicit_request'}}));
  const profile = run(cli, ['candidates', selection, '--runtime=antigravity']);
  assert.equal(profile.status, 0, profile.stderr);
  const {candidates} = JSON.parse(profile.stdout);
  assert.ok(candidates.length);
  assert.ok(candidates.every(({model}) => model === 'pro'));
  const name = run(cli, ['task-name', selection, 'explorer_find_file', '--runtime=antigravity']);
  assert.equal(name.status, 0, name.stderr);
  assert.match(name.stdout, /^explorer_find_file__aox_/);
  fs.writeFileSync(selection, JSON.stringify({taskType: 'find_file_or_code', model: 'flash'}));
  assert.equal(run(cli, ['validate', selection, '--runtime=antigravity']).status, 0);
  fs.writeFileSync(selection, JSON.stringify({taskType: 'find_file_or_code', model: 'flash', reasoning_effort: 't2'}));
  assert.notEqual(run(cli, ['validate', selection, '--runtime=antigravity']).status, 0);
});

const root = path.resolve(__dirname, '..');
const sourceSetup = path.join(root, 'scripts', 'install', 'setup.cjs');

function workspace(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai office installer '));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  return dir;
}

function profileRun(profile, host, setup = sourceSetup) {
  return (action, ...flags) => {
    const result = spawnSync(process.execPath, [setup, action, '--host', host, '--profile', profile, ...flags],
      {encoding: 'utf8'});
    assert.ifError(result.error);
    return result.status === 0 ? JSON.parse(result.stdout) : {error: result.stderr, status: result.status};
  };
}

const hosts = {
  codex: {entry: 'AGENTS.md', settings: 'hooks.json', artifact: 'agents/office-explorer.toml'},
  claude: {entry: 'CLAUDE.md', settings: 'settings.json', artifact: 'agents/office-explorer.md'},
  antigravity: {entry: 'GEMINI.md', settings: 'hooks.json', artifact: 'agents/office-explorer-flash.md'},
  't3-code': {entry: 'AGENTS.md', artifact: 'start-ai-office.ps1'},
};

for (const [host, files] of Object.entries(hosts)) {
  test(host + ' init, doctor and rollback retain personal configuration', t => {
    const profile = workspace(t);
    const unrelated = {personal: {keep: true}};
    const run = profileRun(profile, host);
    const entry = path.join(profile, files.entry);
    const artifact = path.join(profile, files.artifact);
    const settings = files.settings && path.join(profile, files.settings);
    const read = file => fs.readFileSync(file, 'utf8');
    fs.writeFileSync(entry, '# Personal notes\r\nRead them first');
    if (settings) fs.writeFileSync(settings, JSON.stringify(unrelated));

    assert.match(run('doctor').error, /not initialized/);
    assert.equal(fs.existsSync(path.join(profile, '.ai-office-install')), false);
    const result = run('init');
    assert.equal(result.action, 'init', result.error);
    assert.ok(fs.existsSync(path.join(profile, result.backup)));
    assert.match(read(entry), /^# Personal notes\r\nRead them first\n/);
    assert.match(read(entry), /office-core.*SKILL\.md/);
    assert.ok(fs.existsSync(artifact));
    if (settings) assert.deepEqual(JSON.parse(read(settings)).personal, unrelated.personal);
    if (host === 'codex') {
      const installed = JSON.parse(read(settings));
      assert.equal(installed.hooks.Stop.length, 1);
      assert.match(installed.hooks.Stop[0].hooks[0].command, /codex-stop-guard\.cjs/);
      const edited = JSON.parse(read(settings));
      edited.hooks.Stop[0].hooks[0].command += ' --altered';
      fs.writeFileSync(settings, JSON.stringify(edited));
      assert.match(run('doctor').error, /Conflict: local change/);
      fs.writeFileSync(settings, JSON.stringify(installed));
    }
    assert.equal(run('init').changed, 0);
    assert.equal(run('doctor').changed, 0);
    assert.match(run('update').error, /--user-requested/);

    fs.appendFileSync(entry, 'Keep later edits\n');
    if (settings) {
      const current = JSON.parse(read(settings));
      current.personal.later = true;
      const group = {hooks: [{type: 'command', command: 'user-command'}]};
      current[host === 'antigravity' ? 'ai-office' : 'hooks'].PreToolUse.push(group);
      if (host === 'codex') current.hooks.Stop.push(group);
      fs.writeFileSync(settings, JSON.stringify(current));
    }
    assert.equal(run('doctor').changed, 0);
    assert.equal(run('rollback').action, 'rollback');
    assert.equal(read(entry), '# Personal notes\r\nRead them first\nKeep later edits\n');
    assert.equal(fs.existsSync(artifact), false);
    if (settings) {
      const retained = JSON.parse(read(settings));
      assert.deepEqual(retained.personal, {keep: true, later: true});
      const hooks = retained[host === 'antigravity' ? 'ai-office' : 'hooks'];
      const personalHook = {hooks: [{type: 'command', command: 'user-command'}]};
      assert.deepEqual(hooks, host === 'codex' ? {PreToolUse: [personalHook], Stop: [personalHook]} :
        {PreToolUse: [personalHook]});
    }
    assert.match(run('doctor').error, /not initialized/);
  });
}

function copyCheckout(dir) {
  for (const pathname of [
    'hosts', 'skills/office-core/SKILL.md', 'roles', 'config/portable-office-models.json',
    'scripts/install/setup.cjs', 'scripts/install-portable-office.cjs', 'scripts/spawn-model-guard.cjs',
    'scripts/portable-office-hook.cjs', 'scripts/codex-stop-guard.cjs',
  ]) {
    const target = path.join(dir, pathname);
    fs.mkdirSync(path.dirname(target), {recursive: true});
    fs.cpSync(path.join(root, pathname), target, {recursive: true});
  }
  return path.join(dir, 'scripts', 'install', 'setup.cjs');
}

test('Codex updates an existing managed profile with the Stop hook and rolls back', t => {
  const profile = workspace(t);
  const run = profileRun(profile, 'codex');
  const initialized = run('init');
  assert.equal(initialized.action, 'init', initialized.error);
  const hooksPath = path.join(profile, 'hooks.json');
  const statePath = path.join(profile, '.ai-office-install', 'state.json');
  const hooks = JSON.parse(fs.readFileSync(hooksPath, 'utf8'));
  delete hooks.hooks.Stop;
  fs.writeFileSync(hooksPath, JSON.stringify(hooks));
  const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  state.managed['hooks.json'] = state.managed['hooks.json'].filter(hook => hook.event !== 'Stop');
  fs.writeFileSync(statePath, JSON.stringify(state));
  const previousHooks = fs.readFileSync(hooksPath, 'utf8');
  assert.match(run('doctor').error, /Update required/);
  const updated = run('update', '--user-requested');
  assert.equal(updated.action, 'update', updated.error);
  assert.match(JSON.parse(fs.readFileSync(hooksPath, 'utf8')).hooks.Stop[0].hooks[0].command, /codex-stop-guard\.cjs/);
  assert.equal(run('doctor').changed, 0);
  assert.equal(run('rollback').action, 'rollback');
  assert.equal(fs.readFileSync(hooksPath, 'utf8'), previousHooks);
});

test('explicit update replaces relocated hooks, installs changed roles and rolls back one version', t => {
  const dir = workspace(t);
  const profile = path.join(dir, 'profile');
  const previous = profileRun(profile, 'codex');
  const initialized = previous('init');
  assert.equal(initialized.action, 'init', initialized.error);
  const entry = path.join(profile, 'AGENTS.md');
  const originalEntry = fs.readFileSync(entry, 'utf8');
  const config = path.join(profile, 'hooks.json');
  const originalHooks = fs.readFileSync(config, 'utf8');
  const checkout = path.join(dir, 'new checkout');
  const current = profileRun(profile, 'codex', copyCheckout(checkout));
  fs.appendFileSync(path.join(checkout, 'roles', 'explorer.md'), '\n\nAdditional explorer instructions.\n');
  fs.unlinkSync(path.join(checkout, 'roles', 'reviewer.md'));
  const agentDir = path.join(profile, 'agents');
  const explorer = path.join(agentDir, 'office-explorer.toml');
  const reviewer = path.join(agentDir, 'office-reviewer.toml');
  const priorExplorer = fs.readFileSync(explorer, 'utf8');
  assert.match(current('init').error, /explicit user request/);
  assert.match(current('doctor').error, /Update required/);
  const updated = current('update', '--user-requested');
  assert.equal(updated.action, 'update', updated.error);
  assert.notEqual(updated.backup, initialized.backup);
  assert.equal(current('doctor').changed, 0);
  assert.match(fs.readFileSync(explorer, 'utf8'), /Additional explorer instructions/);
  assert.equal(fs.existsSync(reviewer), false);
  const hooks = JSON.parse(fs.readFileSync(config, 'utf8')).hooks.PreToolUse.flatMap(group => group.hooks);
  assert.equal(hooks.length, 1);
  assert.match(hooks[0].command, /new checkout/);

  assert.equal(current('rollback').action, 'rollback');
  assert.equal(fs.readFileSync(entry, 'utf8'), originalEntry);
  assert.equal(fs.readFileSync(config, 'utf8'), originalHooks);
  assert.equal(fs.readFileSync(explorer, 'utf8'), priorExplorer);
  assert.ok(fs.existsSync(reviewer));
  assert.equal(previous('doctor').changed, 0);
});

test('managed changes block update and rollback without overwriting the profile', t => {
  const profile = workspace(t);
  const run = profileRun(profile, 'claude');
  assert.equal(run('init').action, 'init');
  const state = path.join(profile, '.ai-office-install', 'state.json');
  const before = fs.readFileSync(state, 'utf8');
  const agent = path.join(profile, 'agents', 'office-explorer.md');
  fs.writeFileSync(agent, 'personal override');

  assert.match(run('doctor').error, /Conflict: local change/);
  assert.match(run('update', '--user-requested').error, /Conflict: local change/);
  assert.match(run('rollback').error, /Conflict: changed since backup/);
  assert.equal(fs.readFileSync(agent, 'utf8'), 'personal override');
  assert.equal(fs.readFileSync(state, 'utf8'), before);
});

for (const host of ['claude', 'antigravity']) {
  const files = hosts[host];
  const scope = host === 'claude' ? 'hooks' : 'ai-office';
  test(host + ' replaces relocated hooks exactly once in each event', t => {
    const dir = workspace(t);
    const profile = path.join(dir, 'profile');
    const initial = profileRun(profile, host)('init');
    assert.equal(initial.action, 'init', initial.error);
    const config = path.join(profile, files.settings);
    const oldHooks = fs.readFileSync(config, 'utf8');
    const current = profileRun(profile, host, copyCheckout(path.join(dir, 'relocated checkout')));
    const result = current('update', '--user-requested');
    assert.equal(result.action, 'update', result.error);
    assert.equal(current('doctor').changed, 0);
    const hooks = JSON.parse(fs.readFileSync(config, 'utf8'))[scope];
    for (const groups of Object.values(hooks)) {
      const handlers = groups.flatMap(group => group.hooks ?? [group]);
      assert.equal(handlers.length, 1);
      assert.match(handlers[0].args?.[0] ?? handlers[0].command, /relocated checkout/);
    }
    assert.equal(current('rollback').action, 'rollback');
    assert.equal(fs.readFileSync(config, 'utf8'), oldHooks);
  });

  test(host + ' migrates a verified legacy installation and can restore it', t => {
    const profile = fs.realpathSync.native(workspace(t));
    const agentDir = path.join(profile, 'agents');
    const oldRoot = path.join(profile, 'previous checkout');
    const roles = require('./install/legacy-portable-roles.json');
    const {registerHooks} = require('./install-portable-office.cjs');
    const backupRoles = new Map();
    fs.mkdirSync(agentDir);
    for (const [name, {description, instructions}] of Object.entries(roles)) {
      for (const model of host === 'claude' ? [null] : ['flash', 'pro']) {
        const agent = model ? name + '-' + model : name;
        const file = path.join(agentDir, agent + '.md');
        const modelFields = model ? ['subagent: true', 'mainAgent: false', 'model: ' + model] : [];
        const oldGuide = '배정된 역할과 과업만 수행하세요. 공통 운영 규칙은 `' + path.join(oldRoot, 'SKILL.md') +
          '`와 `' + path.join(oldRoot, 'references') + '`를 참조하세요.';
        const content = ['---', '# Generated by AI Office from canonical roles', 'name: ' + agent,
          'description: ' + JSON.stringify(description), ...modelFields, '---', '', instructions, '', oldGuide, ''].join('\n');
        fs.writeFileSync(file, content);
        backupRoles.set(file, content);
      }
    }
    const settings = {personal: true};
    registerHooks(host, agentDir, settings, {scriptsDir: path.join(oldRoot, 'scripts')});
    const config = path.join(profile, files.settings);
    const originalSettings = JSON.stringify(settings);
    fs.writeFileSync(config, originalSettings);
    const run = profileRun(profile, host);

    assert.match(run('init').error, /unmanaged content/);
    assert.match(run('migrate').error, /--user-requested/);
    const role = path.join(profile, files.artifact);
    fs.appendFileSync(role, 'Keep my personal change');
    assert.match(run('migrate', '--user-requested').error, /unverified legacy role/);
    fs.writeFileSync(role, backupRoles.get(role));
    const groups = settings[scope].PreToolUse;
    groups[0].hooks[0].timeout = 42;
    fs.writeFileSync(config, JSON.stringify(settings));
    assert.match(run('migrate', '--user-requested').error, /unverified legacy hooks/);
    fs.writeFileSync(config, originalSettings);

    const migration = run('migrate', '--user-requested');
    assert.equal(migration.action, 'migrate', migration.error);
    assert.ok(fs.existsSync(path.join(profile, migration.backup)));
    assert.equal(run('doctor').changed, 0);
    assert.equal(JSON.parse(fs.readFileSync(config, 'utf8')).personal, true);

    assert.equal(run('rollback').action, 'rollback');
    assert.equal(fs.readFileSync(config, 'utf8'), originalSettings);
    for (const [file, content] of backupRoles) assert.equal(fs.readFileSync(file, 'utf8'), content);
  });
}

test('Codex migrates exact legacy TOMLs, keeps guard options and rolls back intact', t => {
  const profile = workspace(t);
  const agents = path.join(profile, 'agents');
  fs.mkdirSync(agents);
  const roles = require('./install/legacy-portable-roles.json');
  const originalRoles = new Map();
  for (const [name, {description, instructions}] of Object.entries(roles)) {
    const file = path.join(agents, name + '.toml');
    const content = ['name = ' + JSON.stringify(name), 'description = ' + JSON.stringify(description),
      'developer_instructions = """', instructions, '"""', ''].join('\r\n');
    fs.writeFileSync(file, content);
    originalRoles.set(file, content);
  }
  const guard = path.join(profile, 'previous checkout', 'scripts', 'spawn-model-guard.cjs').replace(/\\/g, '/');
  const handler = {statusMessage: 'Checking the delegation model', timeout: 12, type: 'command',
    command: 'node.exe "' + guard + '"'};
  const personal = {type: 'command', command: 'personal-hook'};
  const hooks = {PreToolUse: [{matcher: '^(Agent|.*spawn_agent)$', hooks: [personal, handler]}]};
  const config = path.join(profile, 'hooks.json');
  const originalConfig = JSON.stringify({personalConfig: true, hooks});
  fs.writeFileSync(config, originalConfig);
  const entry = path.join(profile, 'AGENTS.md');
  const legacyEntry = '- Main은 모든 채팅 시작 시 skill catalog에 있는 ai-office의 SKILL.md를 읽고 적용한다. 현재 설치 경로는 ~/.codex/skills/ai-office/SKILL.md다.';
  const personalEntry = '# AI Office 진입점\r\n\r\nQuoted: ' + legacyEntry + '\r\n' + legacyEntry + '\r\n' +
    '- Keep Ponytail and all personal policies.\r\n\r\n# Personal notes\r\nKeep this text.\r\n';
  fs.writeFileSync(entry, personalEntry);
  const run = profileRun(profile, 'codex');
  const changedRole = path.join(profile, hosts.codex.artifact);

  assert.match(run('init').error, /unmanaged content/);
  assert.match(run('migrate').error, /--user-requested/);
  fs.appendFileSync(changedRole, '# Personal change');
  assert.match(run('migrate', '--user-requested').error, /unverified legacy role/);
  fs.writeFileSync(changedRole, originalRoles.get(changedRole));
  handler.command += ' unexpected-arg';
  fs.writeFileSync(config, JSON.stringify({hooks}));
  assert.match(run('migrate', '--user-requested').error, /unverified legacy hooks/);
  fs.writeFileSync(config, originalConfig);

  fs.writeFileSync(entry, personalEntry + legacyEntry + '\r\n');
  assert.match(run('migrate', '--user-requested').error, /duplicate legacy startup entries/);
  assert.equal(fs.readFileSync(entry, 'utf8'), personalEntry + legacyEntry + '\r\n');
  fs.writeFileSync(entry, personalEntry);

  const migrated = run('migrate', '--user-requested');
  assert.equal(migrated.action, 'migrate', migrated.error);
  assert.ok(fs.existsSync(path.join(profile, migrated.backup)));
  assert.equal(run('doctor').changed, 0);
  const current = JSON.parse(fs.readFileSync(config, 'utf8'));
  assert.equal(current.personalConfig, true);
  const handlers = current.hooks.PreToolUse[0].hooks;
  assert.equal(handlers.length, 2);
  assert.deepEqual(handlers[0], personal);
  assert.equal(handlers[1].statusMessage, handler.statusMessage);
  assert.equal(handlers[1].timeout, handler.timeout);
  assert.match(handlers[1].command, /spawn-model-guard\.cjs/);
  assert.doesNotMatch(handlers[1].command, /previous checkout/);
  assert.match(fs.readFileSync(changedRole, 'utf8'), /Generated by AI Office/);
  const migratedEntry = fs.readFileSync(entry, 'utf8');
  assert.equal(migratedEntry.split(/\r?\n/).includes(legacyEntry), false);
  const block = /<!-- AI Office managed entry -->[\s\S]*?<!-- \/AI Office managed entry -->/.exec(migratedEntry)[0];
  assert.equal(migratedEntry, personalEntry.replace('\r\n' + legacyEntry + '\r\n', '\r\n' + block + '\r\n'));
  fs.writeFileSync(entry, migratedEntry.replace('Main reads ', 'Edited startup '));
  assert.match(run('doctor').error, /Conflict: local change/);
  assert.match(run('rollback').error, /Conflict: changed since backup/);
  fs.writeFileSync(entry, migratedEntry + 'Later personal note\r\n');
  assert.equal(run('doctor').changed, 0);

  assert.equal(run('rollback').action, 'rollback');
  assert.equal(fs.readFileSync(entry, 'utf8'), personalEntry + 'Later personal note\r\n');
  assert.equal(fs.readFileSync(config, 'utf8'), originalConfig);
  for (const [file, content] of originalRoles) assert.equal(fs.readFileSync(file, 'utf8'), content);
});
