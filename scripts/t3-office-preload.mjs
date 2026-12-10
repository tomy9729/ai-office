import {accessSync, readFileSync} from 'node:fs';
import * as nodeModule from 'node:module';

const serverVersion = '0.1.13';
const serverBundle = 'server-B8LwMtOy.mjs';
const startupModules = ['bin.mjs', 'binMain-B5Mlz8G0.mjs', 'binCli-C5P4VwmJ.mjs', serverBundle];
const serverModule = /\/apps\/server\/dist\/(bin\.mjs|server-[^/]+\.mjs)$/;
const guardUrl = new URL('./t3-delegation-guard.cjs', import.meta.url).href;

const serviceStart = '\treturn OrchestratorMcpService.of({\n\t\tscheduleTask: fn("OrchestratorMcpService.scheduleTask")';
const serviceEnd = '\t});\n});\nconst layer$40 = effect(OrchestratorMcpService, make$12);';
const capabilitiesStart = '\t\tcapabilities: fn("OrchestratorMcpService.capabilities")(function* (scope, input = {}) {';
const toolDescription = 'Start one child agent with only `task`. No parent history. Separate checkout or PR per child: `isolation:\'worktree\'`. Keep `taskId` for `task_status` and `task_cancel`. No secrets in `task`.';
const guardedToolDescription = toolDescription + ' Run scripts/t3-model-selection.cjs with the full orchestrator_capabilities response and use the first eligible exact target. Generate a fresh lowercase UUID v4 with node:crypto randomUUID() as request.routing.assignmentId before first selection and reuse it through retries. The server derives eligible instances from host capabilities and operator settings. Start task with a version 2 metadata line like `AI Office delegation: {"request":{"taskType":"run_tests","routing":{"policyVersion":2,"role":"TestExecutor","assignmentId":"a87c0cc1-656e-4db3-93ce-f4fffe1f8600"}}}` using the actual task type and AI Office role. Put the work instruction on the next line. For reviews include request.avoidModels with the known implementing model IDs, or [] when none are known. Include providerRestriction for explicit instance restrictions. Record eligible retry outcomes in request.routing.attempts.';
const describeTool = description => `const DelegateTaskTool = make$127("delegate_task", {\n\tdescription: ${JSON.stringify(description)},`;
const delegationStart = [
  '\t\tdelegateTask: fn("OrchestratorMcpService.delegateTask")(function* (callerScope, input) {',
  '\t\t\tconst environmentId = input.target === void 0 ? void 0 : remoteTarget(callerScope, input.target.environmentId);',
];
const remoteRoute = [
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
];
const localCaller = [
  '\t\t\tconst { scope, parent } = yield* loadThreadCaller(callerScope, "delegate_task");',
  '\t\t\tif (input.target?.projectId !== void 0 && input.target.projectId !== parent.thread.projectId) return yield* failure$2("invalid_request", "A local task runs in this thread\'s project. Omit target.projectId, or pass target.environmentId to run it in that environment\'s project.");',
  '\t\t\tconst parentRun = latestActiveRun(parent) ?? (yield* backgroundSubagentRun(scope, parent.thread.id));',
  '\t\t\tif (parentRun === void 0 || parentRun.rootNodeId === null || parentRun.providerInstanceId !== scope.thread.providerInstanceId) return yield* failure$2("parent_not_active", "Delegated tasks require an active run owned by this MCP provider session.");',
];
const receipt = [
  '\t\t\tconst isRetryOfAcceptedDelegation = yield* threadManagement.hasReceipt(commandId);',
  '\t\t\tconst target = yield* resolveTargetRechecking({',
].join('\n');
const resolvedTarget = [
  '\t\t\t\tskipAgentModeRefusal: isRetryOfAcceptedDelegation',
  '\t\t\t});',
  '\t\t\tconst runtimeMode = yield* resolveRuntimeMode(parent.thread.runtimeMode, input.runtimeMode, target);',
].join('\n');

const localValidation = [
  '\t\t\tlet approved;',
  '\t\t\tif (!isRetryOfAcceptedDelegation) {',
  '\t\t\t\tconst capabilities = yield* service.capabilities(callerScope, {});',
  '\t\t\t\ttry {',
  '\t\t\t\t\tconst options = input.target?.options;',
  '\t\t\t\t\tconst optionRecord = options === void 0 ? void 0 : Object.fromEntries(options.map(({ id, value }) => [id, value]));',
  '\t\t\t\t\tif (options !== void 0 && Object.keys(optionRecord).length !== options.length) throw new Error("T3 delegation options must have unique IDs.");',
  '\t\t\t\t\tconst policyInput = options === void 0 ? input : { ...input, target: { ...input.target, options: optionRecord } };',
  '\t\t\t\t\tapproved = aiOfficeGuard.validateT3ToolInput(policyInput, capabilities).target;',
  '\t\t\t\t} catch (error) {',
  '\t\t\t\t\treturn yield* failure$2("invalid_request", `AI Office delegation: ${error.message}`);',
  '\t\t\t\t}',
  '\t\t\t}',
].join('\n');
const resolvedValidation = [
  '\t\t\tconst actual = target.modelSelection;',
  '\t\t\tif (approved !== void 0 && (actual.instanceId !== approved.providerInstanceId || actual.model !== approved.model ||',
  '\t\t\t\t!Object.entries(approved.options).every(([id, value]) => actual.options?.some((option) => option.id === id && option.value === value)))) {',
  '\t\t\t\treturn yield* failure$2("invalid_request", "AI Office delegation: T3 resolved a different provider, model or reasoning option.");',
  '\t\t\t}',
].join('\n');

function guardServer(source) {
  const originalDelegation = [...delegationStart, ...remoteRoute, ...localCaller].join('\n');
  const anchors = [serviceStart, serviceEnd, capabilitiesStart, originalDelegation, receipt, resolvedTarget, describeTool(toolDescription)];
  if (anchors.some(anchor => source.indexOf(anchor) < 0 || source.indexOf(anchor) !== source.lastIndexOf(anchor))) {
    throw new Error(`AI Office delegation guard could not verify the T3 ${serverVersion} server handlers.`);
  }
  const remoteRejection = '\t\t\tif (environmentId !== void 0) return yield* failure$2("invalid_request", "AI Office delegation requires the local T3 server to verify capabilities. Choose a local target.");';
  const guardedDelegationStart = [...delegationStart, remoteRejection, ...localCaller].join('\n');
  const receiptEnd = receipt.indexOf('\n');
  const runtimeModeStart = resolvedTarget.lastIndexOf('\n');
  const ready = JSON.stringify(`AI Office delegation guard active in T3 server ${serverVersion}.\n`);
  return source
    .replace(serviceStart, serviceStart.replace('return ', 'const service = '))
    .replace(serviceEnd, serviceEnd.replace('\n});', '\n\treturn service;\n});'))
    .replace(originalDelegation, () => guardedDelegationStart)
    .replace(receipt, () => `${receipt.slice(0, receiptEnd)}\n${localValidation}${receipt.slice(receiptEnd)}`)
    .replace(resolvedTarget, () => `${resolvedTarget.slice(0, runtimeModeStart)}\n${resolvedValidation}${resolvedTarget.slice(runtimeModeStart)}`)
    .replace(describeTool(toolDescription), () => describeTool(guardedToolDescription))
    .concat(`\nimport aiOfficeGuard from ${JSON.stringify(guardUrl)};\nprocess.stderr.write(${ready});\n`);
}

function load(url, context, nextLoad) {
  if (!url.startsWith('file:')) return nextLoad(url, context);
  const moduleUrl = new URL(url);
  const filename = serverModule.exec(moduleUrl.pathname)?.[1];
  if (filename === undefined) return nextLoad(url, context);

  const manifest = JSON.parse(readFileSync(new URL('../../../package.json', moduleUrl), 'utf8'));
  if (manifest.name !== 't3code-server' || manifest.version !== serverVersion) {
    throw new Error(`AI Office delegation guard requires T3 server ${serverVersion}; found ${manifest.name} ${manifest.version}.`);
  }
  if (filename === 'bin.mjs') {
    try {
      accessSync(new URL(serverBundle, moduleUrl));
    } catch (error) {
      throw new Error(`AI Office delegation guard cannot access T3 server bundle ${serverBundle}.`, {cause: error});
    }
    for (const [index, name] of startupModules.slice(0, -1).entries()) {
      const source = readFileSync(new URL(name, moduleUrl), 'utf8');
      if (!source.includes(`import("./${startupModules[index + 1]}")`)) {
        throw new Error(`AI Office delegation guard could not verify the T3 ${serverVersion} startup route in ${name}.`);
      }
    }
    return nextLoad(url, context);
  }
  if (filename !== serverBundle) {
    throw new Error(`AI Office delegation guard requires T3 server bundle ${serverBundle}; found ${filename}.`);
  }
  const loaded = nextLoad(url, context);
  const source = typeof loaded.source === 'string' ? loaded.source : Buffer.from(loaded.source).toString('utf8');
  return {...loaded, source: guardServer(source)};
}

if (typeof nodeModule.registerHooks !== 'function') {
  throw new Error('AI Office delegation guard requires a Node runtime with registerHooks.');
}
nodeModule.registerHooks({load});
