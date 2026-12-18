'use strict';

const fs = require('node:fs');
const path = require('node:path');

const taskPrefix = 'AI Office task: ';
const isOfficePrompt = prompt => typeof prompt === 'string' && prompt.startsWith(taskPrefix);
const officeType = value => typeof value === 'string' && /^office-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) &&
  value !== 'office-common' && fs.existsSync(path.join(__dirname, '../roles', value.slice('office-'.length) + '.md'));
const t3Code = ['T3CODE_THREAD_ID', 'T3CODE_CLI_PATH', 'T3CODE_DESKTOP_HOST_SCOPE'].some(name => process.env[name]?.trim());
const t3DelegationRequired = 'T3 Code requires delegate_task for AI Office assignments.';

function requestFromPrompt(prompt) {
  const firstLine = typeof prompt === 'string' ? prompt.split(/\r?\n/, 1)[0] : '';
  if (!firstLine.startsWith(taskPrefix)) {
    throw new Error('Start the prompt with AI Office task: <base>__ao_<task_type>.');
  }
  return require('./spawn-task-selection.cjs').selectionFromTaskName(firstLine.slice(taskPrefix.length));
}

function checkClaude(input) {
  const { tool_input: toolInput } = input;
  const { subagent_type, prompt, model, effort, name, team_name } = toolInput ?? {};
  const knownRole = officeType(subagent_type);
  if (t3Code && (knownRole || isOfficePrompt(prompt))) throw new Error(t3DelegationRequired);
  if (!knownRole) {
    if (isOfficePrompt(prompt)) {
      throw new Error('Use a fresh office-* subagent for AI Office assignments.');
    }
    return;
  }
  if (team_name || (name && !toolInput.isolation && /^(1|true)$/i.test(process.env.CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS))) {
    throw new Error('Use an AI Office subagent without teammate mode.');
  }
  if (/^(1|true)$/i.test(process.env.CLAUDE_CODE_SUBAGENT_MODEL_FORCE) || process.env.CLAUDE_CODE_EFFORT_LEVEL) {
    throw new Error('Remove the forced Claude Code subagent model or effort override.');
  }
  if (!model || !effort) throw new Error('Set explicit Claude Agent model and effort arguments.');

  const { validateSelection } = require('./model-selection.cjs');
  const { claude } = require('../config/portable-office-models.json');
  const {guardNative, nativeRole} = require('./workflow/select.cjs');
  const request = requestFromPrompt(prompt);
  checkWorkspaceRole(subagent_type, input, '.claude');
  const pair = {model, reasoning_effort: effort};
  if (!guardNative('claude', request, pair, nativeRole(subagent_type))) validateSelection(request, pair, claude);

}

function checkInstalledRole(agentsDirectory, type, model) {
  let source;
  try {
    source = fs.readFileSync(path.join(agentsDirectory, type + '.md'), 'utf8');
  } catch {
    throw new Error('Install the Antigravity role ' + type + ' in the configured agents directory.');
  }

  const header = source.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1] ?? '';
  const fields = [...header.matchAll(/^(name|model):[ \t]*(.*)$/gm)];
  for (const [field, expected] of [['name', type], ['model', model]]) {
    const values = fields.filter(([, key]) => key === field).map(([, , value]) => value.trim());
    if (values.length !== 1 || ![expected, `"${expected}"`, `'${expected}'`].includes(values[0])) {
      throw new Error('The installed Antigravity role ' + type + ' must declare ' + field + ': ' + expected + '.');
    }
  }
}

function checkWorkspaceRole(type, input, configFolder) {
  const workspacePaths = Array.isArray(input.workspacePaths) ? input.workspacePaths : [];
  const visited = new Set();
  for (const start of [input.cwd, ...workspacePaths]) {
    if (typeof start !== 'string' || !path.isAbsolute(start)) continue;
    for (let dir = path.normalize(start); !visited.has(dir); dir = path.dirname(dir)) {
      visited.add(dir);
      const roles = path.join(dir, configFolder, 'agents');
      if (fs.existsSync(path.join(roles, type + '.md')) || fs.existsSync(path.join(roles, type, 'agent.md'))) {
        throw new Error('Workspace agent ' + type + ' shadows the installed AI Office role.');
      }
      if (fs.existsSync(path.join(dir, '.git'))) break;
    }
  }
}

function checkAntigravity(input, agentsDirectory) {
  const args = input.toolCall.args ?? {};
  const Subagents = !Object.hasOwn(args, 'Subagents') &&
    typeof args.TypeName === 'string' && typeof args.Prompt === 'string'
    ? [args]
    : args.Subagents;
  if (!Array.isArray(Subagents)) {
    if (t3Code) return;
    throw new Error('Expected a Subagents array in invoke_subagent.');
  }
  for (const spec of Subagents) {
    const variant = typeof spec?.TypeName === 'string' && /^(office-[a-z0-9-]+)-(flash|pro)$/.exec(spec.TypeName);
    const knownVariant = officeType(variant?.[1]);
    if (t3Code && (knownVariant || officeType(spec?.TypeName) || isOfficePrompt(spec?.Prompt))) {
      throw new Error(t3DelegationRequired);
    }
    if (!knownVariant) {
      if (isOfficePrompt(spec?.Prompt) || officeType(spec?.TypeName)) {
        throw new Error('Use an installed office-* subagent for AI Office assignments.');
      }
      continue;
    }

    const { TypeName: type, Prompt: prompt, Role: role } = spec;
    const model = variant[2];
    if (typeof role !== 'string' || !role.trim()) throw new Error('Set the Antigravity Role display title.');

    const { validateAntigravitySelection } = require('./model-selection.cjs');
    checkWorkspaceRole(type, input, '.agents');
    checkInstalledRole(agentsDirectory, type, model);
    const {guardNative, nativeRole} = require('./workflow/select.cjs');
    const request = requestFromPrompt(prompt);
    if (!guardNative('antigravity', request, {model}, nativeRole(variant[1]))) validateAntigravitySelection(request, model);
  }
}

function sessionContext(platform) {
  const checkout = path.resolve(__dirname, '..');
  const context = [
    'AI Office 운영 안내입니다. Main은 세션 시작 시 ' + JSON.stringify(path.join(checkout, 'SKILL.md')) + '를 읽고 적용합니다.',
    '배정받은 담당자는 자신의 직무와 배정 범위를 수행하고 Main에 결과를 보고합니다.',
    '착수·진행·최종 사용자 응답에 `### 보고 구분 · 업무명` 제목과 `**보고자:** Main · 업무 조율`을 넣습니다. 담당자는 실제 직무를 쓰고, 발급된 Ticket은 제목과 보고자 사이에 표기합니다.',
  ];
  if (t3Code) {
    context.push(
      'T3 Code의 AI Office 배정은 `delegate_task`를 사용합니다. AI Office 설치 checkout에서 `node scripts/t3-model-selection.cjs -`를 실행합니다. ' +
      '표준 입력 JSON에 `request`와 `orchestrator_capabilities`의 전체 응답인 `capabilities`를 넣고 선택한 후보의 `target`을 사용합니다. ' +
      '가드가 연결된 서버에서 `task` 첫 줄에 `AI Office delegation: {"request":{"taskType":"run_tests","routing":{"policyVersion":2,"role":"TestExecutor","assignmentId":"a87c0cc1-656e-4db3-93ce-f4fffe1f8600","workSize":"M"}}}` 형식으로 실제 선택 요청을 전달합니다. 최초 후보 조회 전에 새 UUID v4를 소문자로 생성해 routing.assignmentId에 넣고 같은 배정의 재시도에도 유지합니다. ' +
      '`allowedProviderInstanceIds`는 선택기와 서버가 도출하므로 요청에서 생략합니다. ' +
      '리뷰 요청의 `avoidModels`에는 알고 있는 구현 모델 ID를 넣고, 해당 모델을 모르면 `[]`를 넣습니다.',
    );
    return context.join('\n');
  }
  const profiles = require('../config/portable-office-models.json')[platform].assessment.profiles;
  const mappings = profiles.map(({ tier, model, reasoning_effort }) => (
    platform === 'claude' ? `${tier} ${model}/${reasoning_effort}` : `${tier} ${model}`
  )).join(', ');
  return context.concat(
    '배정 전 ' + JSON.stringify(path.join(checkout, 'references', 'portable-install.md')) + '의 호스트별 운영 규칙과 모델 정책을 적용합니다.',
    '배정 프롬프트 첫 줄은 `AI Office task: <base>__ao_<task_type>`입니다. 예외 이름은 `scripts/model-selection.cjs task-name`에 `--runtime=' + platform + '`을 전달해 생성합니다.',
    platform === 'claude'
      ? '새 Claude Code 배정은 `Agent`의 `subagent_type: office-<role>`에 `model`과 `effort`를 명시합니다. 표시 제목은 `description`에 전달합니다.'
      : '새 Antigravity 배정은 `invoke_subagent`의 `TypeName: office-<role>-<model>`을 사용하고 `Role`에 표시 제목을 전달합니다. 커스텀 역할의 모델은 frontmatter에서 선택합니다.',
    '현재 초기 모델 매핑은 ' + mappings + '입니다. 가능한 경우 실제 배정 결과에서 모델과 적용된 설정을 확인합니다.',
  ).join('\n');
}

function respond(platform, agentsDirectory, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Expected a hook event object.');

  if (platform === 'claude') {
    if (input.hook_event_name === 'SessionStart' && !input.agent_id) {
      return { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: sessionContext(platform) } };
    }
    if (input.hook_event_name === 'PreToolUse' && ['Agent', 'Task'].includes(input.tool_name)) {
      checkClaude(input);
    }
    return {};
  }

  if (input.hookEventName === 'SessionStart') {
    return { injectSteps: [{ systemMessage: { systemMessage: sessionContext(platform) } }] };
  }
  if (input.hookEventName === 'PreToolUse') {
    if (input.toolCall?.name === 'invoke_subagent') checkAntigravity(input, agentsDirectory);
    return { decision: 'allow' };
  }
  return {};
}

const [platform, agentsDirectory] = process.argv.slice(2);
if (!['claude', 'antigravity'].includes(platform) || !agentsDirectory) {
  process.stderr.write('Usage: node portable-office-hook.cjs <claude|antigravity> <installed agents directory>\n');
  process.exitCode = 1;
} else {
  try {
    const input = JSON.parse(fs.readFileSync(0, 'utf8').replace(/^\uFEFF/, ''));
    process.stdout.write(JSON.stringify(respond(platform, agentsDirectory, input)));
  } catch (error) {
    const reason = 'AI Office model selection: ' + (error instanceof SyntaxError ? 'Invalid hook or inventory JSON.' : error.message);
    const output = platform === 'claude'
      ? { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } }
      : { decision: 'deny', reason };
    process.stdout.write(JSON.stringify(output));
  }
}
