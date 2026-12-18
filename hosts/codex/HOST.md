# Codex

Install with `node scripts/install/setup.cjs init --host codex --profile <CODEX_HOME>`. The managed block in AGENTS.md points to the checkout's office-core skill. The installer renders roles into agents/office-*.toml and merges the spawn model guard and Stop report guard into hooks.json. Review the hooks under Settings > Hooks and start a new session to load updated roles. Use native spawn outside T3 Code and the T3 adapter inside a T3 thread.

## 병렬 위임

[공통 병렬 절차](../../references/parallel-delegation.md)의 조사·테스트 단계에서 Main은 리더에게 허용된 자식 위임과 범위를 배정 메시지에 명시합니다. 기존 역할이 설치되어 있으면 이 지시를 프롬프트로 전달하며 역할을 매번 재생성하지 않습니다. 선택 결과의 `hostArguments`를 사용해 네이티브 `collaboration.spawn_agent`에 `task_name`, `agent_type`, `model`, `reasoning_effort`, `fork_turns: "none"`을 전달합니다.

호출 응답에서 관측한 자식의 고유 ID를 해당 task·시도의 `receipt.agentId`로 기록합니다. 목록의 표시 이름이나 요청한 모델을 실제 실행 모델의 관측값으로 취급하지 않습니다. 해당 호출과 연결된 고유 ID를 확인할 수 없으면 접수 증거를 만들지 말고 그 배정을 차단합니다.

## 기존 프로필 이전

설치된 `Stop` 훅은 실행 계획에 기록 의무가 있고 Workspace가 설정된 턴에서 `complete`의 보고서 저장 증거를 확인합니다. 버전별 실행은 현재 `plan`과 `complete`의 `runId`, `runSchemaVersion`, `planVersion`, `workVersion`도 일치해야 합니다. 기록 대상 실행을 재개하는 턴에서는 원래 필수 게이트·`taskStages`와 현재 버전을 유지한 입력으로 먼저 `office.cjs plan`을 호출해 그 턴과 실행 상태를 등록하고, 같은 실행의 증거를 `complete`에 전달합니다. 사용자의 계획 승인은 기존 증거를 이어서 사용합니다. 기존 프로필을 갱신한 뒤 Settings > Hooks에서 새 정의를 신뢰하고 새 세션에서 동작을 확인합니다.

사용자가 이전을 요청한 기존 Codex 프로필에 전환 명령을 사용합니다. 대상은 관리 매니페스트가 없고 이전 Office 역할 TOML과 spawn 모델 가드 훅이 있는 프로필입니다.

```text
node scripts/install/setup.cjs migrate --host codex --profile <existing-CODEX_HOME> --user-requested
```

설치기는 이전 역할과 훅을 확인한 뒤 백업을 남기고 갱신합니다. 기존 Office 역할과 훅을 확인할 수 없거나 관리 중인 프로필이면 충돌을 반환합니다. 이전 후 같은 프로필에 `doctor`를 실행하고 Settings > Hooks의 훅과 새 세션의 Office 역할을 확인합니다. 복구가 필요한 경우 [README의 롤백 명령](../../README.md#설치)을 사용합니다.
