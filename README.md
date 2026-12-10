# AI Office

Version: **1.0.1**
Source of Truth: [tomy9729/ai-office](https://github.com/tomy9729/ai-office)

AI Office는 대표(User)의 요청을 업무 조율자(Main)가 분석하고 필요한 담당자(Sub Agent)와 함께 수행하는 수평 원팀입니다. Main은 상사가 아니며 역할과 모델에 서열을 두지 않습니다. 회사·프로젝트 지식은 외부 Plugin, Skill 또는 프로젝트 AGENTS.md에 둡니다.

## Core Concept과 Main / Sub Agent

Role/Concept은 직무, Model은 모델과 수행 역량이며 독립적으로 선택합니다. Team은 원팀, Skill/Plugin은 업무 도구와 전문 업무 지식, AGENTS.md는 프로젝트 규칙입니다. Plan은 작업 계획, Delegation은 업무 배정, Review는 리뷰, QA는 검증, Report는 업무 보고, Decision log는 의사결정 기록, Core는 운영 규칙입니다.

Main은 요구사항 확정·사용자 질문과 답변 중계, 코드 읽기, 계획, 영향 판단, 역할·모델 선택, 결과 통합과 업무 완료 기준 확인을 맡습니다. 증거 기반 최종 품질 판단은 QA가 담당합니다. 코드 수정과 test/lint/typecheck/build/commit 실행은 Sub Agent에 맡깁니다. 모든 개발 변경에 Implementer, 독립 Reviewer, TestPlanner, TestExecutor를 각각 배정합니다. 추가 역할과 병렬 실행은 범위와 위험을 고려해 선택합니다.

| Role / 직무 | 책임 |
|---|---|
| Planner / 요구사항 정의 담당 | Main이 위임한 계획 작업의 요구사항 분석·질문안·실행 명세 전달 |
| Questioner / 요구사항 공백 검토 담당 | 결과를 크게 바꿀 사용자 결정의 공백을 읽기 전용으로 독립 검토하고 질문안 전달 |
| Explorer / 조사 담당 | 진입점·호출 흐름·기존 패턴·영향 범위 조사 |
| Debugger / 문제 분석 담당 | 재현 조건·진단 절차 설계와 실패 증거 기반 근본 원인 분석 |
| Implementer / 개발 담당 | Main이 정한 범위의 제품·테스트 코드 작성과 수정 |
| Reviewer / 리뷰 담당 | diff·요구사항·회귀·안전성 독립 검토 |
| TestPlanner / 테스트 설계 담당 | 변경 범위와 요구사항의 테스트 계획 설계 |
| TestExecutor / 테스트 실행 담당 | 계획 그대로 실행하고 case별 결과·증거 기록 |
| QA / 최종 품질 판단 담당 | 실제 증거를 해석해 요구사항과 전체 품질 최종 판단 |
| Specialist / 전문 담당 | 지정된 기술·도메인 조사와 제한된 자문 |

역할 정의는 [roles/](roles)에 있습니다. 현재 runtime이 제공하는 agent_type을 선택하거나, 필요한 office-* 값이 없으면 지원되는 일반 agent(예: default)에 원본 역할의 developer_instructions와 task 조건을 전달합니다. office-planner 또는 office-questioner가 현재 세션에 없으면 이 fallback을 쓰며 설치 후 즉시 도구에 나타난다고 가정하지 않습니다. 없는 API를 만들지 않으며 위임이 불가능한 경우 제한을 보고합니다. child는 배정된 결과를 보고한 뒤 task를 끝내고 Office를 다시 구성하지 않습니다. 후속 task도 [Agent 재사용 규칙](SKILL.md#agent-실행과-종료)을 적용합니다. 종료 기능은 runtime이 제공하는 범위에서만 사용합니다.

서브에이전트는 [작업 유형별 모델 선택 정책](references/model-selection.md)에 따라 배정합니다. 작업 유형과 계층은 [model-policy.json](references/model-policy.json), 현재 런타임에 맞춘 모델·effort와 평가 근거는 [model-inventory.json](references/model-inventory.json)에 있습니다. [선택 검증 도구](scripts/model-selection.cjs)와 신뢰한 [spawn hook](#spawn-hook-설치)은 같은 정책을 사용합니다. 담당자 표시와 생성 예시는 [SKILL.md](SKILL.md#담당자-표시-제목)와 [템플릿](references/templates.md#담당자-표시와-할당)을 따릅니다.

기존 결과를 표시할 때 요청·확인 모델 정보가 없으면 `Role · Task`와 `role_action_target`을 사용합니다.

## Workflow와 Execution Plan

실행 모드의 개발 변경은 문구·설정·문서·Core 변경을 포함해 난이도와 관계없이 목표·완료 기준 확인(Planner Gate) → 기존 구현·흐름·영향 확인 → Implementer 구현 → 독립 Reviewer 검토와 필요한 수정·재검토 → TestExecutor가 리뷰를 마친 최종 버전에서 TestPlanner의 승인된 계획 실행 → Main 최종 확인·보고 순서로 진행합니다. 프로젝트 AGENTS.md와 적용한 전문 Skill의 필수 검사 규칙을 우선 적용합니다.

방법과 완료 기준이 정해진 기계적 요청은 Main이 PLANNER_PASS로 통과시킵니다. 범위가 제한되어도 접근·순서·검증을 정해야 하면 Planner에 `simple_execution_plan`(T2)으로 위임하고, 복잡한 계획은 실제 작업 유형에 따라 T3 이상으로 위임합니다. 드러나지 않은 사용자 결정이 결과를 크게 바꿀 수 있으면 선택적으로 Questioner를 배정하며 Planner와 병렬로 실행할 수 있습니다. 중요한 질문은 Main이 다른 담당자의 완료를 기다리지 않고 즉시 사용자에게 전달합니다. NEED_INFO는 의존 단계만 보류하며 독립적인 읽기 작업은 계속합니다. READY 실행 명세, 질문 중계와 재질문 예시는 [Planner 운영](references/planner.md), 필수 경계는 [Planner Gate](SKILL.md#planner-gate)를 따릅니다. Planner 상태는 기존 업무·전체 metadata와 분리합니다. 업무량과 내부 배정 전략을 독립적으로 판단합니다. Main은 구현 난이도·영향 범위·불확실성·실패 위험을 각각 1~3점으로 판단해 LOW/MEDIUM/HIGH 전략을 선택하고, 실패 위험 3점은 합계와 무관하게 HIGH로 처리합니다. 점수는 내부 판단에만 쓰며 기존 필수 검증·독립성과 모델 선택 기준을 유지합니다. Explorer의 근거는 Main을 통해 필요한 후속 역할에 전달하고, 부족하거나 변경으로 무효화된 부분만 추가 확인합니다. 저위험 변경은 기존 검사나 변경 결과를 확인하는 실행 검사 한 건으로 검증 계획을 간결하게 작성할 수 있습니다. 실행 수단이 없으면 차단 사유를 보고합니다. 실행 중 변경으로 인한 결함이 확인되면 수정·재검토를 거쳐 최종 검사를 다시 실행합니다. 복잡하거나 고위험인 변경은 필요한 조사·실패 분석·QA를 추가하고 독립 작업을 병렬화합니다. 최소 절차·독립 리뷰·QA 선택 기준은 [SKILL.md](SKILL.md#최소-절차와-검증-선택), 팀 예시는 [teams.md](references/teams.md)를 참고합니다.

Plan Mode 최종 계획은 `<proposed_plan>` 안의 `AI OFFICE · WORK ORDER`로 작성합니다. 크기에 맞는 양식은 [templates.md](references/templates.md#plan-mode-업무-계획서), 실행 경계와 선택 규칙은 [SKILL.md](SKILL.md#plan-mode-업무-계획서)가 원본입니다.

기록 가치가 있는 요청은 같은 티켓으로 후속 작업을 연결합니다. 동시 발급 가능성이 있으면 전체 UUID, 직렬 발급과 배타적 예약이 가능한 환경에서만 순번을 사용합니다. [업무 티켓 규칙](SKILL.md#업무-티켓)을 따릅니다.

T3 Code의 새 배정에는 라우팅 정책 v2를 사용합니다. 전체 업무의 XS–XL 분류로 계획과 검증 범위를 정한 뒤, 각 배정의 실제 작업 유형에 따라 T1–T5 계층을 선택합니다. 가드는 승인 범위에 맞는 Codex·Claude·기존 Antigravity 인스턴스에서 현재 1순위 대상을 검증합니다. Reviewer 배정과 코드 리뷰에는 업무 크기와 관계없이 확인된 구현 회사와 다른 회사의 후보를 사용합니다. 제공자 제한, 리뷰 독립성과 최대 세 번의 안전한 시도 조건은 [T3 Code 배정 절차](references/model-selection.md#t3-code-배정)를 따릅니다.

## 업무 채팅 보고

제목·보고자·발급된 Ticket을 표시하고 결과부터 전달합니다. 작은 작업은 **결과·변경 / 검증·제한 / 상태·후속 조치** 세 묶음, 복잡한 작업은 상세 양식을 사용합니다. 필수 정보와 담당자 식별·모델 표시 규칙은 [SKILL.md](SKILL.md#공통-응답문서-스타일), 작성 예시는 [templates.md](references/templates.md)가 원본입니다. 모든 착수·진행·최종 응답에 보고 양식을 항상 적용하며 일반 질의응답·아이디어·확인도 제목·보고자와 핵심 답변을 짧게 담습니다. 상위 지침과 사용자 명시 출력 제약을 우선하고 티켓·파일 저장 대상은 기존 규칙을 유지합니다.

## Report Architecture

Core는 기록 방법과 템플릿을 관리하고, 외부 AI Office Workspace는 실제 업무 보고서·INDEX·결정·Dashboard 데이터를 보관합니다. Project Repository와 Project Knowledge는 실제 코드와 프로젝트 지식이며 Workspace 밖에 둡니다. 템플릿 원본은 [references/templates.md](references/templates.md)입니다. 회사·프로젝트 규칙, PC 경로와 실제 업무 데이터는 Core Git에 넣지 않습니다.

범용 역할·모델 선택·위임, Plan·Review·QA, 완료·보고 방법과 설치 연결의 변경은 Core Git 대상입니다. 일반 업무의 보고서·INDEX·결정 기록 갱신만으로는 AI Office Git 변경·commit·push가 필요하지 않습니다.

## Completion State와 Reporting

`work_status`는 업무 상태, `status`는 기록을 포함한 전체 상태입니다. 업무가 완료됐어도 기록이 남으면 PARTIAL(기록 미완료), 기록 진행이 막히면 BLOCKED(기록 차단)로 표시합니다. 상태를 추정하거나 실패를 완료로 기록하지 않습니다.

업무 완료 조건은 [SKILL.md](SKILL.md#보고와-완료), Workspace 설정·저장·실패 복구와 같은 티켓 재개는 [workspace.md](references/workspace.md#업무와-기록-완료)를 따릅니다. `recording_issue`는 확인된 기록 실패 단계와 이유를 담는 선택 문자열이며 기존 metadata와 schema_version 2를 유지합니다.

## Size·MD·Report metadata와 Dashboard

Size는 업무 범위와 투입 규모이며 S(명확한 단일 변경), M(여러 파일·역할), L(넓은 영향·여러 단계)만 사용합니다. 난이도·모델 역량·직급을 뜻하지 않습니다. MD는 업무량을 사람 기준 공수로 환산한 추정치이며 실행 시간·Token·모델 성능으로 계산하지 않습니다. Plan에는 Size와 estimated_md, Report에는 YAML metadata와 선택적인 final_md를 기록합니다. INDEX는 final_md를 우선합니다.

Markdown Report → metadata 집계 → data.json → 인터랙티브 HTML 순서이며 Report가 원본입니다. Current와 일·주·월별 Archive는 인터넷·CDN·서버 없이 file://로 여는 단일 HTML Operations Console입니다. Overview / Analytics / History / Health로 전환하며 차트와 업무 목록은 Project·전체 상태·업무 상태·Size·Role·Model·날짜·검색 상태를 공유합니다. 필터 chip·초기화, 정렬·페이지 이동, 업무 상세 dialog, URL hash의 탐색 상태 복원과 뒤로/앞으로 이동을 지원합니다. Decision은 날짜만 적용하며 연결 없는 업무 metadata를 추정하지 않습니다. 모델 선택은 Report의 배정 기록에서 계층·작업 유형별 사용, 매핑 준수율, 승급, 미등록 작업 및 실패·재시도를 집계합니다. 요청값과 독립 관측한 실행 모델을 구분합니다. Dashboard의 목적·설계 기준은 [Workspace 규칙](references/workspace.md)에 유지합니다. 과거 metadata가 없으면 별도 표시하거나 해당 집계에서 제외하며 추정하지 않습니다.

```powershell
python scripts/generate_dashboard.py --workspace /path/to/workspace --timezone Asia/Seoul
python scripts/generate_dashboard.py --workspace /path/to/workspace --timezone Asia/Seoul --date 2026-10-07
```

Report·INDEX·필요한 Decision 저장 뒤 실행합니다. `--date`는 스냅샷 기간의 기준일이고 기본값은 지정 timezone의 현재 날짜입니다. 해당 일·주·월 파일 하나씩을 갱신합니다. DB·서버·watcher·실시간 Agent 상태 수집은 추가하지 않습니다. 상세 규칙과 제한은 [Workspace 규칙](references/workspace.md), metadata 예시는 [템플릿](references/templates.md)을 따릅니다.

T3 배정에 제공자 계열·난이도·정책 버전·시도 사유와 실제 관측한 시간·사용량·검증 결과를 기록하면 Dashboard에서 확인할 수 있습니다. 세 제공자 계열이 같은 우선순위로 모두 적격인 T3 최초 배정에는 Codex 35%, Claude 40%, Gemini(Antigravity) 25%의 선택 가중치를 적용합니다. Dashboard에는 이 정책 비중과 관측된 종료 비중이 표시됩니다. 사용량과 제공자 비중을 비교할 때는 표본 범위·관측률·출처와 사용량 단위를 함께 봅니다. [배정 기록 규격](references/workspace.md#모델-배정-기록), [관측 비교 절차](references/model-selection.md#실행-확인과-비교)

## 변경 이력

미출시 MINOR에서는 T3 Code 라우팅 v2, 승인된 제공자와 리뷰 독립성 필터, 확인된 실패에 대한 제한된 재시도, Report의 배정 관측값을 추가합니다. 모든 개발 변경에 위임 구현, 독립 리뷰와 필요한 수정·재검토, 최종 버전 실행 검증을 적용합니다. 기존 T3 요청과 이전 Report는 계속 읽습니다.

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

## Project-specific Skills와의 관계

AI Office는 일을 수행하는 방식을 정합니다. 프로젝트 AGENTS.md와 전문 Skill은 기술 스택, 디렉터리 구조, 코드 규칙, 검증 명령, 배포, 도메인 지식을 정합니다. 회사 또는 개인 프로젝트의 규칙을 AI Office 본체에 복제하지 않습니다.

회사 환경 예: `AI Office + 회사 전문 Plugin + 프로젝트 AGENTS.md`. Explorer는 프로젝트 조사 Skill을, Reviewer는 회사 검토 Skill을, QA는 해당 프로젝트 검증 기준을 조합합니다. 기존 회사 Plugin은 그대로 사용합니다.

개인 환경 예: `AI Office + my-web-app/AGENTS.md + 필요한 project-specific Skill`. 회사 Plugin 없이도 열 역할, 계획·위임·통합·검증·보고·완료 판단을 사용할 수 있습니다.

## 설치

Claude Code와 Antigravity CLI에서 같은 Git checkout을 사용하려면 [설치 및 검증](references/portable-install.md)을 따릅니다.

T3 Code는 [가드가 연결된 Windows 로컬 웹 서버](references/model-selection.md#t3-code-배정)로 접속합니다. 설치 checkout을 갱신한 뒤 같은 checkout에서 서버를 다시 시작하고, 활성 메시지와 v2 요청 허용·거절을 확인합니다. [테스트 가이드](references/testing.md#모델-선택-검증)

새 PC의 로컬 사용자 Skill 발견 경로는 `~/.agents/skills`입니다. 설치본 자체를 원본 Git checkout으로 사용하여 설치본과 변경 원본을 하나로 둡니다. 다음 명령은 PowerShell 기준입니다.

```powershell
New-Item -ItemType Directory -Path "$HOME/.agents/skills" -Force | Out-Null
git clone https://github.com/tomy9729/ai-office.git "$HOME/.agents/skills/ai-office"
```

기존 PC에서 catalog가 이미 `~/.codex/skills/ai-office`를 발견한다면 그 경로를 그대로 Git checkout으로 사용합니다. 기존 파일이 있는 경로에는 clone하지 않습니다. 먼저 기존 Skill, 전역 AGENTS.md와 역할을 `~/.codex/backups`처럼 Skill 발견 경로 밖에 백업하고 내용 차이를 검토합니다.

역할은 Codex의 사용자 custom-agent 경로인 `~/.codex/agents`에서 참조합니다. 아래 명령은 새 PC의 빈 역할 경로를 대상으로 합니다. 기존 동명 파일의 사본이 원본과 같은지 먼저 확인하고, 같을 때만 동기화합니다. 내용이 다르면 백업을 대체하지 말고 변경 파일로 보고합니다. SymbolicLink는 Windows Developer Mode 또는 관리자 권한이 필요할 수 있습니다.

```powershell
$officeInstall = "$HOME/.agents/skills/ai-office"
New-Item -ItemType Directory -Path "$HOME/.codex/agents" -Force | Out-Null
Get-ChildItem -LiteralPath "$officeInstall/roles" -Filter 'office-*.toml' | ForEach-Object {
    New-Item -ItemType SymbolicLink -Path (Join-Path "$HOME/.codex/agents" $_.Name) -Target $_.FullName
}
```

링크 권한이 없으면 동명 역할을 먼저 백업하고 원본과 차이를 검토한 뒤 열 office 역할만 복사합니다. 다른 custom agent는 건드리지 않습니다.

```powershell
$officeInstall = "$HOME/.agents/skills/ai-office"
New-Item -ItemType Directory -Path "$HOME/.codex/agents" -Force | Out-Null
Get-ChildItem -LiteralPath "$officeInstall/roles" -Filter 'office-*.toml' | ForEach-Object {
    $target = Join-Path "$HOME/.codex/agents" $_.Name
    if (-not (Test-Path -LiteralPath $target)) { Copy-Item -LiteralPath $_.FullName -Destination $target }
}
```

기존 복사 설치는 `~/.codex/skills/ai-office` checkout과 `~/.codex/agents`의 열 역할 복사본을 유지합니다. 설치본 역할을 직접 편집하지 않고 repo의 roles를 원본으로 사용합니다. 업데이트 후에는 아래 동기화 명령을 실행합니다. 링크를 쓸 수 있으면 checkout 하나가 Skill과 역할의 공통 원본입니다. 역할 파일은 name, description, developer_instructions를 사용하며 config.toml 변경은 필요하지 않습니다. 업데이트로 새 office 역할이 생기면 없는 파일은 추가하고, 기존 설치본은 이전 원본과 비교해 사용자 변경이 없을 때만 갱신합니다. 다른 custom agent는 건드리지 않습니다. 현재 세션의 catalog가 즉시 갱신된다고 가정하지 말고 다음 세션에서 Skill과 역할이 발견되는지 확인합니다.

전역 AGENTS.md에는 [examples/AGENTS.example.md](examples/AGENTS.example.md)의 진입점과 필요한 개인 설정만 둡니다. 프로젝트 지침은 프로젝트 AGENTS.md에 둡니다. Skill 폴더 전체를 junction으로 연결하는 대신 실제 checkout을 발견 경로에 둡니다.

설치 경로와 custom-agent 형식의 근거: [Skills 문서](https://learn.chatgpt.com/docs/build-skills), [Subagent 문서](https://learn.chatgpt.com/docs/agent-configuration/subagents). runtime마다 도구와 기능은 세션에서 다시 확인합니다.

### Spawn hook 설치

Node.js를 사용할 수 있고 Codex가 `PreToolUse` 및 `spawn_agent` hook을 제공하는 환경에서 설정합니다. Codex 사용자 설정의 `~/.codex/hooks.json`에 아래 `PreToolUse` 항목을 추가합니다. 예시의 절대 경로를 실제 설치 checkout 경로로 바꿉니다. Windows의 경우 경로 구분자는 예시처럼 `/`로 쓸 수 있습니다.

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "^(Agent|.*spawn_agent)$",
        "hooks": [
          {
            "type": "command",
            "command": "node \"C:/path/to/ai-office/scripts/spawn-model-guard.cjs\""
          }
        ]
      }
    ]
  }
}
```

이전의 `spawn-model-guard.cjs`를 참조하는 기존 항목이 있으면 해당 항목의 `command`만 설치 checkout의 스크립트로 바꿉니다. 다른 hook과 Codex 설정을 보존합니다. 위 사용자 설정 matcher가 검사하는 spawn에는 [AI Office 작업 유형 접미사](references/model-selection.md#후보-조회와-spawn-검증)가 필요합니다.

설정 변경 뒤 Codex의 **Settings > Hooks** 또는 CLI의 `/hooks`에서 해당 항목과 스크립트를 검토하고 신뢰를 등록합니다. 다음 세션에서 활성 상태와 허용·거부 동작을 [테스트 가이드](references/testing.md#모델-선택-검증)로 확인합니다. hook을 지원하지 않거나 신뢰 검토가 완료되지 않은 경우 Main이 CLI로 사전 검사하고 런타임의 강제 적용 여부를 별도로 보고합니다. [Codex Hooks 문서](https://learn.chatgpt.com/docs/hooks)

## 업데이트와 변경

```powershell
git -C "$HOME/.agents/skills/ai-office" status --short
git -C "$HOME/.agents/skills/ai-office" pull --ff-only
```

기존 경로 설치는 위 명령의 경로를 `~/.codex/skills/ai-office`로 바꿉니다. 로컬 변경이 있으면 먼저 검토·commit하거나 별도 보존하며 강제로 덮어쓰지 않습니다. 연결된 역할은 checkout 갱신을 따라갑니다. 업데이트 후 현재 세션의 지원 ID와 effort를 [인벤토리 갱신 절차](references/model-selection.md#인벤토리-갱신)로 검토합니다. 이전 모델 비교 hook을 사용 중이면 [설치 절차](#spawn-hook-설치)에 따라 해당 항목을 전환합니다.

복사 설치는 pull 전에 현재 `roles`를 별도 경로에 보존합니다. pull 후 설치본을 그 이전 원본과 비교해 사용자 변경이 없을 때만 갱신하고, 차이가 있으면 해당 파일을 보존합니다. 아래 `$previousRoleDir`는 pull 전에 보존한 역할 디렉터리입니다.

```powershell
$officeInstall = "$HOME/.agents/skills/ai-office"
$previousRoleDir = "$HOME/.codex/backups/ai-office-roles-before-update" # pull 전에 복사한 roles
Get-ChildItem -LiteralPath "$officeInstall/roles" -Filter 'office-*.toml' | ForEach-Object {
    $target = Join-Path "$HOME/.codex/agents" $_.Name
    $previous = Join-Path $previousRoleDir $_.Name
    if (-not (Test-Path -LiteralPath $target)) { Copy-Item -LiteralPath $_.FullName -Destination $target }
    elseif ((Test-Path -LiteralPath $previous) -and (Get-FileHash -LiteralPath $target).Hash -eq (Get-FileHash -LiteralPath $previous).Hash) {
        Copy-Item -LiteralPath $_.FullName -Destination $target -Force
    }
}
```

AI Office 개선은 Core 변경 여부 확인 → 원본 checkout 변경 → 대상 diff·민감정보 검토 → 검증·review → commit → GitHub push → 다른 PC에서 pull 순서로 관리합니다. 별도 복사 설치본을 수정했다면 변경을 원본 checkout에 반영한 뒤 이 순서를 따릅니다. 가능한 환경에서는 commit·push까지 완료해야 하며 실패하거나 실행할 수 없으면 PARTIAL로 표시하고 원인과 남은 조치를 보고합니다. GitHub가 공통 원본이며 각 PC는 설치 checkout입니다. push에는 해당 저장소의 쓰기 권한이 있는 Git 인증이 필요합니다. 다른 계정의 기존 인증을 덮어쓰지 않습니다. 회사·프로젝트 전용 수정은 외부 Plugin/Skill에 둡니다. 배포 시스템, installer, package manager와 CI는 추가하지 않습니다.

버전은 README에서 관리합니다. PATCH는 문구·작은 운영 규칙 보완, MINOR는 역할·workflow·기록 기능 추가, MAJOR는 핵심 운영 구조 변경입니다. Tag는 필요할 때 사용합니다.

## 패키지와 라이선스

```text
ai-office/
├─ SKILL.md
├─ README.md
├─ LICENSE
├─ .gitignore
├─ .gitattributes
├─ roles/office-*.toml
├─ references/model-selection.md
├─ references/model-policy.json
├─ references/model-inventory.json
├─ references/planner.md
├─ references/testing.md
├─ references/teams.md
├─ references/templates.md
├─ references/workspace.md
├─ scripts/model-selection.cjs
├─ scripts/spawn-task-selection.cjs
├─ scripts/spawn-model-guard.cjs
├─ scripts/start-t3-office.ps1
├─ scripts/t3-office-preload.mjs
├─ scripts/t3-delegation-guard.cjs
├─ scripts/t3-model-policy.json
├─ scripts/t3-model-selection.cjs
├─ scripts/test_model_selection.cjs
├─ scripts/test_spawn_model_guard.cjs
├─ scripts/generate_dashboard.py
├─ scripts/test_generate_dashboard.py
├─ scripts/dashboard.html
├─ scripts/check_dashboard.cjs
└─ examples/AGENTS.example.md
```

[LICENSE](LICENSE)는 현재 라이선스 정책입니다. 소유자의 확인 없이 오픈소스 라이선스를 임의로 부여하지 않습니다.
