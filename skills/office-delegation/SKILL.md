---
name: office-delegation
description: 조사·구현·기록 등 실제 작업을 배정하거나 독립성·공유 범위·후속 배정·종료를 확인할 때 사용합니다.
---

# 역할 배정과 인계

## 원팀의 역할과 권한

User는 대표, Main은 요구사항 정의와 업무 조율자, Sub Agent는 배정된 업무의 담당자입니다. Main은 상사가 아니며 역할과 모델에 서열을 두지 않는 수평 원팀입니다. 회사식 표현은 기술적 책임을 이해하는 보조 표현입니다.

용어의 회사식 표현은 [README](../../README.md)를 참고합니다.

- Main은 요구사항 확정·사용자 질문과 답변 중계, 배정된 조사·계획 결과의 통합, 영향 판단, Concept/모델 선택, 결과 통합과 업무 완료 기준 확인을 책임집니다. evidence 기반 최종 품질 판단은 QA, 정적 독립 diff 리뷰는 Reviewer가 담당합니다. 코드 쓰기와 test/lint/typecheck/build/commit 실행은 담당 Sub Agent에 위임합니다. Sub Agent는 배정된 작업을 수행하며 기본적으로 새 하위 agent를 만들지 않습니다.
- Role/Concept은 담당 책임으로, 모델은 맡길 실제 작업의 [모델 선택 정책](../../references/model-selection.md)으로 선택합니다.
- 필요한 Concept 파일만 읽습니다: [Planner 요구사항 정의 담당](../../roles/planner.md), [Questioner 요구사항 공백 검토 담당](../../roles/questioner.md), [Explorer 조사 담당](../../roles/explorer.md), [Debugger 문제 분석 담당](../../roles/debugger.md), [Implementer 개발 담당](../../roles/implementer.md), [Reviewer 리뷰 담당](../../roles/reviewer.md), [TestPlanner 테스트 설계 담당](../../roles/test-planner.md), [TestExecutor 테스트 실행 담당](../../roles/test-executor.md), [QA 최종 품질 판단 담당](../../roles/qa.md), [Specialist 전문 담당](../../roles/specialist.md). 같은 직무를 여러 명 쓸 때 각자 고유 이름과 비겹치는 범위를 정합니다.
- [공통 역할 지침](../../roles/common.md)과 역할별 Markdown이 책임의 원본입니다. 호스트에 등록하는 TOML은 실행용 어댑터이며 agent를 자동 생성하거나 권한을 바꾸지 않습니다. 실행 도구의 권한 경계는 별도로 지킵니다.

Main은 모든 실제 파일·코드·설정·로그·Git 조사부터 실행과 기록까지 담당자에게 위임합니다. Main 자신은 사용자 대화, 질문과 결정 중계, 배정, 의존성 조율, 결과 해석과 보고를 맡습니다. Child 간 직접 연락·배정은 하지 않습니다. Child가 발견한 정보·차단·질문은 Main이 필요한 담당자에게 전달합니다.

## 작업 운영

1. Planner Gate에서 목표·범위·완료 기준을 확인하고 Explorer에게 실제 파일·호출 경로·기존 구현과 검증 방법 조사를 맡깁니다. 모든 호스트에서 개발 변경의 업무 티어를 정해 [티어별 절차](../office-workflow/SKILL.md#최소-절차와-검증-선택)의 역할·순서를 적용합니다. 실행 모드의 기록 대상 요청이면 업무 티켓을 발급하며 Plan Mode에서는 기존 티켓만 사용합니다. 작고 명확한 변경은 목적·범위·제약·검증 기준을 짧게 전달합니다.
2. Plan Mode에서는 아래 업무 계획서 규칙을 자동 적용합니다. 실행 모드에서도 Planner Gate와 업무 티어에 따라 계획을 배정합니다. 복잡하거나 영향이 큰 변경의 초기 방향은 10줄 이내로 요약합니다. 초기 요약의 10줄 기준은 Plan Mode의 최종 계획서에 적용하지 않습니다.
3. 추가 역할은 변경의 위험과 범위에 맞춥니다. 독립 작업은 병렬 이득이 있을 때 병렬화하고 겹치는 파일을 쓰는 일은 순차화합니다. 정식 테스트 실행은 구현과 해당 티어에서 테스트에 선행하는 리뷰·재검토가 끝난 뒤 진행합니다. 현재 세션의 동시 실행 한도는 도구에서 확인하고 계획에만 반영하며 다음 세션의 고정 설정으로 기록하지 않습니다. 한도에 도달하면 진행 중 task 종료를 기다리고, 슬롯이 해제되지 않을 때만 runtime이 제공하는 종료 방법을 사용합니다. 한도만을 이유로 task에 부적합한 모델에 배정하지 않습니다.
4. 배정 전에 [모델 선택 정책](../../references/model-selection.md)으로 후보를 확인하고 검증한 model·reasoning effort를 새 agent의 생성 인자로 지정합니다. 네이티브 `collaboration.spawn_agent`에서는 `task_name`에 정책 작업 유형을 전달하고 `fork_turns=none`을 명시합니다. 배정 사유와 작업 맥락은 배정 본문 및 해당 Report에 남깁니다. 후속 작업은 [Agent 실행과 종료](#agent-실행과-종료)를 따릅니다.
5. 네이티브 위임에서 runtime이 custom-agent 선택을 제공하면 선택한 역할에서 생성한 호스트 정의을 사용합니다. 현재 collaboration.spawn_agent가 office-* agent_type을 제공하면 해당 값을 선택합니다. agent 선택 인자가 없거나 필요한 office-* 값이 지원되지 않는 runtime에서는 지원되는 일반 agent(예: default)에 공통·역할별 Markdown의 지침과 task 조건을 메시지로 전달합니다. 현재 세션에 office-planner 또는 office-questioner agent_type이 없으면 이 fallback을 사용하며 설치 후 다음 세션에서 역할 발견을 확인합니다. Concept 형식을 적용할 수 없거나 위임 도구가 없으면 위임 제한을 보고합니다.

   T3 Code의 새 배정은 [가드가 연결된 서버의 `delegate_task`](../../references/model-selection.md#t3-code-배정)와 라우팅 정책 v2를 사용합니다. 최초 후보 조회 전에 새 소문자 UUID v4를 생성해 `routing.assignmentId`에 넣고 같은 배정의 재시도에도 유지합니다. 전체 업무의 XS–XL 값은 `routing.workSize`에 쓰고, 각 배정의 실제 `taskType`과 AI Office 직무를 별도로 정합니다. 정해진 테스트 집합 실행은 전체 업무의 크기와 관계없이 `run_tests`(T1)입니다. `orchestrator_capabilities` 전체 응답을 선택기에 전달합니다. 선택기와 서버 가드는 실행 가능하고 운영자 설정에서 허용된 Codex·Claude·Antigravity 인스턴스를 모두 고려합니다. `routing.allowedProviderInstanceIds`는 자동 도출 결과이며, 배정 요청에서는 생략합니다. `task` 첫 줄의 `AI Office delegation: <JSON>`에는 실제 후보 조회에 사용한 요청과 근거를 담고, 선택기의 1순위 `target`을 그대로 전달합니다. Reviewer 배정이나 코드 리뷰에는 업무 크기에 관계없이 확인한 구현 모델 ID와 제공자 인스턴스 ID를 전달합니다. 구현 회사가 확인되면 다른 회사의 후보만 사용하고, 허용된 후보가 없으면 배정 제한을 보고합니다. AI 구현 회사가 미확인 상태면 Reviewer 배정을 보류합니다. 사람이 작성했다면 작성 근거를 기록합니다. QA 전용 XL 검증에도 확인한 구현 모델과 인스턴스 ID를 전달합니다.

   헤더 다음 줄부터 공통·역할별 Markdown의 지침과 배정에 필요한 최소 범위·완료 조건을 보냅니다. `title`에는 담당자 표시 제목을 지정합니다. 호스트 `role`은 Planner의 `design`, Questioner의 `research`처럼 지원되는 값을 사용하며 `request.routing.role`에는 AI Office 직무명을 씁니다. Planner와 Questioner를 함께 배정하면 `mode: "async"`를 쓰고 먼저 완료 알림을 받은 결과부터 회수합니다. 가드는 현재 capability로 새 배정을 재검증합니다. 가드가 활성화되지 않았거나 적격 후보·필요한 도구가 없으면 실행 제한을 보고합니다. 실행 전 확정 거절이나 완료된 결과의 결함은 [T3 재시도 절차](../../references/model-selection.md#실패-확인과-재시도)를 적용합니다.

6. 각 할당은 **문제·완료 조건 / 담당 범위·작업 경계 / 보존할 동작 / 검증 방법과 기대 결과**의 네 묶음을 먼저 전달합니다. 기존 조사 중 후속 역할에 필요한 범위·근거·주의사항을 해당 묶음에 포함하고 티켓·업무 제목·표시 제목·요청 모델 등 작업별 식별 정보도 전달합니다. 역할·공통 보고 양식은 담당자가 접근 가능한 원본을 참조하고 접근할 수 없으면 필요한 내용을 메시지에 포함합니다. 여러 agent가 함께 작업하며 다른 사람의 변경을 되돌리지 않아야 한다는 제약을 유지합니다.
7. 요구사항을 만족하는 최소 범위만 바꿉니다. 필수 제약과 구현 가이드를 구분하고 확인하지 않은 파일·API·타입을 지어내지 않습니다. 중요한 미확정 사항만 질문하며 독립적으로 진행할 수 있는 일은 계속합니다.
8. Main은 Reviewer와 TestExecutor가 반환한 대상 버전·diff 근거·실제 검증 결과로 충돌을 해결합니다. 결함은 원인, 근거, 수정 범위, 기대 결과를 정해 재위임합니다.

Explorer는 조사 범위, 파일 경로·심볼과 필요한 줄·revision, 의존성·데이터 흐름, 확인 사실과 추론, 주의사항·미확인 사항을 간결히 구조화해 Main에 전달합니다. Main은 후속 역할에 필요한 부분만 기존 할당 메시지로 전달합니다. Implementer는 기존 결과를 우선 활용하고 부족한 부분만 추가 조사하되 수정 대상의 현재 코드는 확인합니다. Reviewer는 조사 결과를 참고하면서 현재 코드와 diff를 독립 검토합니다. 변경으로 무효화된 사실만 재확인하며 조사 저장소·새 파일·공유 전담 agent는 만들지 않습니다.

Team은 원팀이며, 담당자 구성은 업무 티어별 필수 역할과 [조합 예시](../../references/teams.md)를 참고합니다. Plan, Agent Report와 최종 보고는 [템플릿](../../references/templates.md)의 필요한 부분만 읽습니다.

## 담당자 표시 제목

- 기본 제목은 `[Role] · [Model Full Name] · [Task]`입니다. Role은 실제 담당 직무를 쓰고 Model Full Name은 명시적으로 요청하거나 독립 확인한 실제 모델 ID를 사용합니다. 영구 규칙과 예시에는 변동 가능한 모델 ID를 고정하지 않습니다. 요청이 없으면 독립적으로 확인된 모델을 표시 기준으로 사용할 수 있습니다. 둘 다 없으면 모델을 생략한 `Role · Task` 제목을 사용합니다. 요청값은 requested_model에 기록하며 실행 모델 확인 여부는 별도로 출력하지 않습니다. 임의 모델 이름이나 모델 placeholder를 넣지 않습니다.
- Task는 짧고 구체적인 대상과 수행 내용으로 적어 한 줄에서 직무·모델·범위를 파악하게 합니다. `core update`, `verify`, `review`, `fix`, `investigate`, `docs`, `test`처럼 대상이나 내용이 불명확한 제목은 피합니다.
- 적용 대상은 runtime의 Sub Agent 목록에 표시되는 실제 인스턴스 이름입니다. 표시 이름/title 인자가 있으면 위 형식을 직접 전달합니다. 메시지·보고에만 제목을 적고 목록에도 적용됐다고 보고하지 않습니다.
- 현재 collaboration.spawn_agent의 task_name에는 `role_model_action_target__ao_<task_type>`을 기본으로 사용합니다. 복합 배정과 예외는 [정책의 task-name 명령](../../references/model-selection.md#후보-조회와-spawn-검증)을 사용합니다. 모델 부분은 선택한 실제 모델 ID를 ASCII 소문자·숫자·밑줄로 정규화해 사용합니다. 모델을 명시하거나 독립 확인하지 못했으면 모델 부분을 생략한 `role_action_target`을 사용합니다. action_target은 수행 내용과 대상이 드러나는 짧고 구체적인 영문 snake_case로 씁니다(예: `trace_login_api`, `fix_ap_tree`, `review_chart_diff`, `check_tree_selection`). 대상 없는 `verify`, `test` 같은 이름은 피합니다. 할당 메시지에는 원래 한국어·가운뎃점 제목을 병기하고 채팅 보고에는 담당 직무·업무 항목 안에 넣습니다. 예시는 [템플릿](../../references/templates.md)을 따릅니다.
- 생성 전에 실제 Role과 표시 제목, 모델과 명시 요청값의 일치(요청이 없으면 독립적으로 확인된 모델과 비교하며 둘 다 없으면 모델 검사 생략)를 확인합니다. 네이티브 `collaboration.spawn_agent`에서는 모델 약칭과 `action_target`의 수행 내용과 대상도 확인합니다.
- 네이티브 `collaboration.spawn_agent`로 생성한 직후 `collaboration.list_agents`의 `agent_name` 경로가 전달한 task_name을 포함하는지 확인하며, 불일치하거나 확인하지 못하면 이름 적용 완료로 보고하지 않고 전달값·관측값·제한을 보고합니다.
- 현재 list_agents의 agent_name은 task_name을 포함한 경로이며 메시지의 표시 제목과 별개입니다. 앱 UI가 이름을 변환할 수 있으므로 한국어·가운뎃점·소수점의 정확한 표시를 보장하지 않습니다. 생성 인자에 규칙을 적용한 사실과 정확한 UI 형식의 미확인·미지원 제한을 구분해 보고합니다.
- 새로 생성하는 agent부터 적용합니다. 현재 도구에는 기존 인스턴스 이름 변경 API가 없으므로 없는 setter나 우회를 만들지 않습니다. 상위 chat의 set_thread_title을 Sub Agent 목록 이름 변경으로 사용하지 않습니다.

## Agent 실행과 종료

같은 인스턴스에 후속 작업을 보내기 전에 `node scripts/workflow/office.cjs reuse input.json`을 호출합니다. 입력은 새 작업에서 받은 `select` 결과인 `selection`, 필요한 직무와 범위인 `required`, 그리고 기존 인스턴스의 `existing`입니다. `existing`에는 실제 직무·범위, 모델·effort 또는 T3 `target`, `configurationEvidence`와 해당하는 리뷰·QA 독립성 근거를 전달합니다. `reuse: true`이고 호스트가 후속 배정을 지원할 때 재사용합니다. `false`면 반환한 `reasons`를 확인하고 새 배정이나 차단으로 처리합니다.

- agent는 배정된 결과와 실제 검증·제한을 Main에 보고하면 해당 task 실행을 끝냅니다. 새 작업을 스스로 찾거나 전체 Office 운영을 재시작하지 않습니다.
- 후속 작업도 [모델 선택 정책](../../references/model-selection.md)을 적용합니다. 역할·담당 범위와 리뷰 독립성을 확인하고 기존 agent의 모델·effort가 새 작업 조건과 맞을 때 재사용합니다. 기존 설정이 불명확하거나 다른 조합이 필요하면 필요한 범위와 검증 근거를 전달해 새 agent를 생성합니다.
- T3 Code에서 배정 호출이 접수되면 `taskId`를 보관하고 `task_status`와 사용할 수 있는 실행 증거로 상태와 결과를 확인합니다. 타임아웃이나 응답 유실도 먼저 기존 작업과 부작용을 확인한 뒤 [실패 확인과 재시도](../../references/model-selection.md#실패-확인과-재시도)의 경계를 적용합니다.
- Main은 불필요해진 실행을 runtime이 제공하는 interrupt/stop으로 중단합니다. close 기능이 제공되면 완료 후 닫을 수 있지만 없는 종료 API를 만들거나 final 응답만으로 runtime agent가 제거되었다고 보고하지 않습니다.
