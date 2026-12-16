# AI Office

Source: [tomy9729/ai-office](https://github.com/tomy9729/ai-office)

AI Office는 User의 요청을 Main이 조율하고 필요한 담당자에게 조사·계획·구현·독립 리뷰·검증을 배정하는 수평 원팀입니다. Main은 사용자와의 대화, 배정과 결과 통합을 맡습니다. 직무는 맡을 책임으로, 모델과 effort는 실제 배정 내용으로 정합니다. 사용자·회사·프로젝트 지식과 실행 기준은 해당 AGENTS.md, 전문 Skill 또는 Plugin에서 가져옵니다.

## 시작과 사용

Main은 [office-core](skills/office-core/SKILL.md)에서 시작하고 [스킬 정책](config/skill-policy.json)으로 해당 단계에 필요한 스킬만 읽습니다. 기존 ai-office 진입은 [호환 SKILL.md](SKILL.md)에서 연결합니다. 위임받은 담당자는 공통 지침과 배정된 역할만 적용합니다.

| 주제 | 원본 |
|---|---|
| 사용자 질의, 진행·결과 보고 | [communication](skills/office-communication/SKILL.md), [템플릿](references/templates.md) |
| 대화형 기획, Planner Gate, Plan Mode | [planning](skills/office-planning/SKILL.md), [Planner 운영](references/planner.md) |
| 공통 개발 순서·재작업 | [workflow](skills/office-workflow/SKILL.md), [팀 예시](references/teams.md) |
| 역할·위임·모델 | [delegation](skills/office-delegation/SKILL.md), [model-selection](skills/office-model-selection/SKILL.md) |
| 독립 변경 리뷰 | [review](skills/office-review/SKILL.md) |
| 테스트 설계·실행·QA | [testing](skills/office-testing/SKILL.md) |
| 티켓·Report·Dashboard·상태 | [recording](skills/office-recording/SKILL.md), [completion](skills/office-completion/SKILL.md) |
| 설치·갱신·Core 변경 | [maintenance](skills/office-maintenance/SKILL.md) |

Role/Concept은 직무, Team은 원팀입니다. 열 직무는 [공통 및 역할별 지침](roles/)을 사용합니다. Workspace의 저장 및 Dashboard 집계 설정은 [Workspace 규격](references/workspace.md)을 따릅니다. XS–XL은 규모 정보입니다. 개별 배정 T1–T5는 실제 작업의 모델과 effort 선택에 사용합니다. Report의 Size는 S/M/L로 유지하며 XS는 S, XL은 L로 기록합니다. 개별 위임의 작업 계층과 완료 상태는 각각 해당 정책에서 정합니다.

운영 스킬에서 정책 조회가 필요한 시점에 저장소 루트에서 다음 형식으로 호출합니다. `input.json`은 해당 조회의 JSON object이며 `-`를 지정하면 표준 입력에서 받습니다. 성공 시 JSON 결과를 반환하며, 입력 또는 정책 오류는 종료 코드 1과 표준 오류의 `error`를 확인합니다.

```text
node scripts/workflow/office.cjs <skills|settings|plan|select|reuse|complete> [input.json|-]
```

[진입과 설정](skills/office-core/SKILL.md), [단계 계획](skills/office-workflow/SKILL.md), [배정 후보](skills/office-model-selection/SKILL.md), [후속 재사용](skills/office-delegation/SKILL.md#agent-실행과-종료), [완료 검증](skills/office-completion/SKILL.md)을 따릅니다.

## 설치

[Codex 플러그인](.codex-plugin/plugin.json)은 이 저장소의 `skills/`를 제공하며, [standalone marketplace](.agents/plugins/marketplace.json)는 등록한 체크아웃의 저장소 루트를 사용합니다. 플러그인 발견, 역할 설정과 훅은 별도로 확인합니다. 기존 ai-office 복사본·링크·전역 지침에서 전환할 경우 현재 근거와 사용자 수정 내역을 확인한 뒤 [유지보수 규칙](skills/office-maintenance/SKILL.md)을 따릅니다.

| 호스트 | 설치와 실행 확인 |
|---|---|
| Codex | [Codex 어댑터](hosts/codex/HOST.md) |
| Claude Code | [Claude Code 어댑터](hosts/claude/HOST.md) |
| Antigravity CLI | [Antigravity 어댑터](hosts/antigravity/HOST.md) |
| T3 Code | [T3 Code 어댑터](hosts/t3-code/HOST.md) |

요청된 작업에 한해 저장소 루트에서 아래 명령을 사용합니다. `<host>`는 `codex`, `claude`, `antigravity`, `t3-code` 중 하나이며 `<host-config-dir>`에는 해당 호스트 프로필의 실제 경로를 지정합니다.

```text
node scripts/install/setup.cjs doctor --host <host> --profile <host-config-dir>
node scripts/install/setup.cjs init --host <host> --profile <host-config-dir>
node scripts/install/setup.cjs update --host <host> --profile <host-config-dir> --user-requested
node scripts/install/setup.cjs rollback --host <host> --profile <host-config-dir>
```

### 기존 프로필 이전

사용자가 전환을 요청하면 기존 AI Office Codex 프로필 또는 이전 portable installer로 설치한 Claude Code·Antigravity 프로필에 `migrate`를 사용합니다. 대상은 관리 매니페스트가 없는 기존 프로필입니다. 설치기는 이전에 생성한 Office 역할과 훅을 확인하고 프로필의 `.ai-office-install/`에 복원용 사본을 저장한 뒤 현재 역할과 진입점을 적용합니다. 이미 초기화됐거나 이전 역할·훅에 확인할 수 없는 변경이 있으면 충돌을 반환합니다. 성공하면 같은 프로필에 `doctor`를 실행하고 새 세션에서 역할과 위임 훅을 확인합니다. 필요한 경우 위 `rollback`으로 이전 설정을 복구합니다. 이전 훅을 다시 실행하려면 기존 체크아웃 경로가 유효해야 합니다.

```text
node scripts/install/setup.cjs migrate --host <codex|claude|antigravity> --profile <host-config-dir> --user-requested
```

Codex 프로필에는 이전 Office 역할 TOML과 spawn 훅이 있어야 합니다. 이전 후 Codex의 Settings > Hooks에서 갱신된 훅을 확인하고 새 세션을 시작합니다. [Codex 어댑터](hosts/codex/HOST.md)

## Spawn hook 설치

Codex hook의 설치·신뢰 및 다음 세션 확인은 [Codex 어댑터](hosts/codex/HOST.md)를 따릅니다. 다른 호스트는 각 어댑터가 명시하는 시작·위임 통합을 사용합니다. 역할 지침과 훅의 범위는 실제 런타임 권한에 따릅니다.

## 업데이트와 변경

업데이트는 명시적으로 요청된 경우에 수행합니다. 기존 설정과 사용자 변경을 보존하고 지원 버전·검증 범위를 확인합니다. 진입 단계에서 fetch·설치·갱신하지 않습니다. 메커니즘과 저장 규정의 변경은 [유지보수](skills/office-maintenance/SKILL.md)를 따릅니다.

## 변경 이력

플러그인 첫 패키지 1.0.0은 단일 운영 문서를 11개 스킬로 나누고, 역할·정책·호스트 설정의 원본과 호환 진입을 제공합니다. 기존 Workspace와 모델 정책의 이력은 아래 설치형 AI Office 버전 기록을 참조하세요.

플러그인 전환 직전의 미출시 변경은 단일 개발 절차와 배정별 모델 티어, T3 Code 라우팅 v2, 승인된 제공자와 리뷰 독립성 필터, 확인된 실패에 대한 제한된 재시도, Report의 배정 관측값을 추가합니다. 기존 T3 요청과 이전 Report는 계속 읽습니다.

1.0.1은 Codex V2에서 암호화되는 배정 메시지 대신 생성 인자의 평문 작업 이름에서 계층 정책을 확인합니다.

1.0.0은 역할별·비용 우선 모델 선택을 작업 유형별 T1~T5 매핑, 런타임 모델 인벤토리, 실행 전 검증 hook과 배정 기록으로 교체한 MAJOR 변경입니다. 기존 설치는 [spawn hook 설치](#spawn-hook-설치)에 따라 이전 hook 설정을 전환합니다. 과거 보고서는 기존 형식으로 읽고 배정값을 소급 추정하지 않습니다.

0.8.3은 당시 모델 선택의 구현·독립 리뷰 기준을 다듬은 PATCH 변경입니다.

0.8.2는 내부 위험 기반 배정 기준과 Explorer → Main → 후속 역할의 조사 재사용을 기존 절차에 통합한 PATCH 변경입니다. 새 역할·문서·metadata 없이 필수 검증·역할 독립성·모델 선택 기준을 유지합니다.

0.8.1은 역할 정의에서 모델 ID를 제거하고 당시 생성 전 확인을 보완한 PATCH 변경입니다. 0.8.0은 TestPlanner/TestExecutor를 추가해 테스트 설계·실행을 분리하고, QA의 증거 기반 최종 판단·Debugger의 실패 분석 경계를 정의한 MINOR 변경입니다. 테스트 역할과 browser·권한 제약은 [testing.md](references/testing.md)에 있습니다. 새 역할은 동기화 후 다음 세션에서 확인합니다.

0.7.2는 당시 정의된 실행과 복합 판단의 모델 선택을 구분한 PATCH 변경입니다.

0.7.1은 Main이 항상 요구사항 정의와 직접 질문을 담당하고 복잡한 분석만 별도 Planner에 위임하도록 명확히 한 PATCH 변경입니다.

0.7.0은 Planner 역할, 구현 전 요구사항 Gate와 실행 중 재질문·명세 전달을 추가한 MINOR 변경입니다. Main의 최종 책임·역할과 모델의 독립 선택·기존 업무 및 전체 상태·Plan Mode 실행 경계를 유지합니다.

0.6.3은 후속 task의 agent 재사용 판단과 실행 한도 처리를 명확히 한 PATCH 변경입니다.

0.6.2는 당시 모델 선택 기준을 보완한 PATCH 변경입니다.

0.6.1은 모든 채팅 응답의 보고 형식과 전송 전 누락 확인을 강화하고 짧은 질의·확인 예시를 보완한 PATCH 변경입니다.

0.6.0은 최소 절차·위험 기반 검증 선택·짧은 위임과 보고·UUID 기본 발급·문서 책임·재사용 지식을 정리하고 기록 차단·실패 이유·동일 티켓 재개를 보완한 MINOR 변경입니다.

0.5.4는 Plan Mode의 통합 업무 계획서와 크기별 실행 계획 작성 규칙을 보완한 PATCH 변경입니다.

0.5.3은 모델 표기를 명시 요청값 중심으로 정리한 운영 규칙 보완입니다.

0.5.2는 업무 채팅 보고에 보고자 표시를 추가한 운영 규칙 보완입니다.

0.5.1은 업무 채팅 보고 양식과 저장 보고서 정책을 구분한 운영 규칙 보완입니다.

0.5.0은 표시 정보 fallback과 업무·전체 상태 분리, Dashboard 업무 상태 탐색을 추가한 MINOR 변경입니다.

0.4.0은 단일 HTML의 Operations Console과 연결된 데이터 탐색을 추가한 MINOR 변경입니다.

0.3.0은 원팀·역할·Core 경계를 유지하면서 Workspace·공수·Dashboard 기록 기능을 추가하므로 MINOR 변경입니다.

## 패키지와 라이선스

스킬·정책·역할·호스트 어댑터와 실행 도구는 저장소의 해당 디렉터리에 있습니다. 기존 라이선스는 [LICENSE](LICENSE)를 따릅니다.
