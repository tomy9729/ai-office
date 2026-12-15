# Claude Code와 Antigravity CLI 설치

기존 Codex 프로필의 이전 명령과 훅 확인은 [Codex 어댑터](../hosts/codex/HOST.md#기존-프로필-이전)를 따릅니다.

## 설치와 갱신

[office-core](../skills/office-core/SKILL.md), [공통·직무별 역할 Markdown](../roles/)과 [모델 정책](../config/model-policy.json)이 공통 원본입니다. 두 CLI의 서브에이전트 정의는 설치 시 같은 공통 및 직무별 Markdown에서 생성합니다. Node.js와 사용할 CLI가 필요합니다.

Claude Code의 기존 구성 경로는 `~/.claude` 또는 `CLAUDE_CONFIG_DIR`, Antigravity CLI의 기존 구성 경로는 `~/.gemini/config`입니다. 현재 쓰고 있는 구성 디렉터리를 확인한 뒤 `--profile`에 명시합니다. 저장소 루트에서 대상에 맞는 명령을 실행합니다.

```powershell
node scripts/install/setup.cjs init --host claude --profile "<Claude 구성 디렉터리>"
node scripts/install/setup.cjs init --host antigravity --profile "<Antigravity 구성 디렉터리>"
node scripts/install/setup.cjs doctor --host <claude|antigravity> --profile "<구성 디렉터리>"
node scripts/install/setup.cjs update --host <claude|antigravity> --profile "<구성 디렉터리>" --user-requested
node scripts/install/setup.cjs rollback --host <claude|antigravity> --profile "<구성 디렉터리>"
```

진입이나 일반 업무에서 자동 갱신하지 않습니다. 사용자가 요청한 갱신에서 checkout 이동이나 역할 원본 변경의 영향을 확인합니다. 새 세션에서 시작 훅의 공통 진입점, 실제 역할 발견 및 해당 CLI의 위임 가드가 적용되는지 확인합니다. 개인 Workspace와 시간대는 해당 CLI가 읽는 개인 지침에 설정합니다. [Claude Code 어댑터](../hosts/claude/HOST.md) · [Antigravity CLI 어댑터](../hosts/antigravity/HOST.md)

이전 portable installer가 설정한 기존 프로필이고 관리 매니페스트가 없다면 사용자 요청에 따라 `init` 대신 아래 명령을 실행합니다. 이전 Office 역할·훅에 변경이나 불일치가 있으면 덮어쓰기 전에 충돌을 반환합니다. 성공 후 해당 프로필에 `doctor`를 실행하고 새 세션에서 확인합니다.

```powershell
node scripts/install/setup.cjs migrate --host claude --profile "<Claude 구성 디렉터리>" --user-requested
node scripts/install/setup.cjs migrate --host antigravity --profile "<Antigravity 구성 디렉터리>" --user-requested
```

## 역할과 모델 선택

Main은 작업을 기존 T1~T5 정책으로 분류합니다. 역할은 작업 책임을, 모델은 필요한 작업 계층을 기준으로 고릅니다. 위임 프롬프트의 첫 줄에는 `AI Office task: <base>__ao_<task_type>`을 적습니다. 기존 `task-name` 명령으로 만든 복합 작업과 예외 메타데이터도 사용할 수 있습니다.

```powershell
node scripts/model-selection.cjs candidates selection.json --runtime=claude
node scripts/model-selection.cjs task-name selection.json explorer_find_file --runtime=antigravity
```

각 명령에서 대상에 따라 `claude` 또는 `antigravity`를 지정합니다. 작업 유형과 입력 JSON은 [공통 모델 정책](model-selection.md)을 따릅니다. Antigravity 후보에 표시되는 내부 `t1`~`t5`는 정책 계층 식별용입니다. 위임이나 보고에 effort 값으로 보내지 않습니다.

| 작업 계층 | Claude Code | Antigravity CLI |
|---|---|---|
| T1 | sonnet / low | flash |
| T2 | sonnet / medium | flash |
| T3 | sonnet / high | pro |
| T4 | opus / high | pro |
| T5 | opus / max | pro |

Claude Code의 `Agent` 호출은 `office-<role>`을 고르고 `model`과 `effort`를 명시합니다. 훅은 요청 인자를 검증합니다. 모델 별칭의 실제 버전과 런타임 설정의 우선순위는 Claude Code가 결정합니다. 실제 모델을 기록해야 할 때는 서브에이전트의 실행 기록이나 `/tasks`에서 확인합니다. 훅은 표준 프로젝트 `.claude/agents/`의 동일 이름을 차단합니다. 세션의 `--agents`와 같은 추가 등록 방식에도 Office 역할 이름은 중복 사용하지 않습니다.

Antigravity CLI의 `invoke_subagent`는 `office-<role>-flash` 또는 `office-<role>-pro`를 고릅니다. 훅은 등록된 역할 파일의 모델 계층과 작업 정책이 맞는지 확인합니다. 이 호출은 개별 모델 ID와 추론 수준을 받지 않으므로, 검증 대상은 역할에 설정된 `flash`/`pro` 계층입니다. 훅은 작업 경로의 표준 `.agents/agents/`에서 같은 이름을 발견하면 배정을 차단합니다. 별도 역할 검색 설정에도 Office 역할 이름은 중복 등록하지 않습니다.

작업 분류와 예외 근거의 사실성은 Main이 확인합니다.

## 공통 운영 기능

- Claude Code와 Antigravity CLI의 계획 모드는 호스트가 허용하는 출력 형식을 사용합니다. `AI OFFICE · WORK ORDER`와 S/M/L 양식, 구현 전 확인과 승인 경계는 공통 스킬을 따릅니다. Codex의 전용 태그와 협업 도구 인자는 해당 호스트에서만 사용합니다.
- 배정 후 자식 ID와 상태는 Claude Code의 작업 목록 또는 Antigravity의 서브에이전트 목록에서 확인합니다. 재배정 전 기존 모델과 역할을 확인할 수 없으면 새 역할 실행으로 배정하고, 독립 검토와 고정 테스트 계획의 책임을 유지합니다.
- 브라우저 테스트는 [호스트별 브라우저 계약](testing.md#testexecutor-규칙과-플랫폼-한계)을 따릅니다. 보고서·티켓·INDEX·Dashboard는 공통 문서와 기존 저장 형식을 사용합니다. Antigravity에서 관측되지 않은 모델 ID나 effort는 보고 metadata에서 `null`로 둡니다. Dashboard 갱신에는 Python과 지정한 Workspace 쓰기 권한이 필요합니다.

## 실행 확인

저장소만 검증할 때는 아래 Node 테스트를 실행합니다. 임시 경로에 두 CLI 설정을 만들고 공식 이벤트 형식의 입력을 실제 훅 프로세스에 전달합니다. 계정 인증이나 API 연결은 필요하지 않습니다.

```powershell
node --test scripts/test_portable_office.cjs
```

CLI에 직접 적용한 뒤 런타임 검증이 필요한 경우 다음 세 가지를 확인합니다.

1. 새 세션에서 단순 인사를 보내 제목과 Main 보고자 표시가 나오는지 확인합니다.
2. `find_file_or_code`로 Explorer에게 테스트 파일 하나를 찾도록 배정합니다. Claude Code는 `office-explorer`에 `sonnet / medium`, Antigravity는 `office-explorer-flash`를 사용합니다. 부모의 응답과 CLI 실행 기록에서 자식의 실제 호출 및 반환을 확인합니다.
3. 같은 작업에 Claude Code는 `opus / high`, Antigravity는 `office-explorer-pro`를 보냅니다. 훅 거부 결과가 나오고 자식이 실행되지 않았는지 확인합니다.

[Claude Code 훅](https://code.claude.com/docs/en/hooks) · [Claude Code 서브에이전트](https://code.claude.com/docs/en/sub-agents) · [Antigravity 훅](https://antigravity.google/docs/hooks) · [Antigravity 서브에이전트](https://antigravity.google/docs/subagents)
