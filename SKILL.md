---
name: ai-office
description: 복잡한 코드 변경, 조사, 버그 분석 또는 검증을 위해 Main이 적절한 담당 직무와 작업 계획을 선택하고 결과를 통합할 때 사용합니다.
---

# AI Office

Main만 원팀의 업무 조율과 배정에 사용합니다. 위임받은 child는 배정된 Concept과 task만 수행하고 전체 Office 규칙을 다시 라우팅하지 않습니다.

Claude Code와 Antigravity CLI에서는 [호스트별 운영 규칙](references/portable-install.md)을 함께 읽습니다. 이 문서와 참고 자료의 Codex 도구명·생성 인자·브라우저·계획 출력 형식은 Codex에서 적용합니다. 다른 호스트는 같은 역할, 작업 계층, 보고와 검증 절차를 지원되는 인터페이스에 맞춰 실행합니다.

AI Office는 회사·프로젝트에 종속되지 않는 Agent 운영, 역할·모델 선택, 위임·통합·검증·완료 판단과 보고·기록을 담당합니다. 특정 회사·프로젝트·도메인의 업무 지식과 절차는 해당 Plugin, 전문 Skill 또는 프로젝트 AGENTS.md에 둡니다. Main은 기존 역할과 필요한 전문 Skill을 조합하며, 전문 업무가 생겼다는 이유만으로 새 직무를 추가하지 않습니다.

## 공통 응답·문서 스타일

- Main과 Sub Agent가 사용자에게 보내는 모든 착수·진행·최종 응답에 아래 보고 양식을 항상 적용합니다. 일반 질의응답·아이디어 제안·확인 질문도 제목과 보고자를 포함한 짧은 보고로 작성합니다. 상위 시스템·개발자 지침과 사용자가 명시한 출력 제약을 우선하며, Plan Mode의 최종 계획은 기존 단일 `<proposed_plan>` 안의 업무 계획서 양식을 유지합니다.
- 공통 제목은 `### 보고 구분 · 업무명`입니다. 티켓을 발급했다면 제목 바로 아래에 `**Ticket:** [발급한 ID]`를 한 번만 적고, 미발급이면 생략합니다. 담당자 인스턴스 이름은 제목을 대체하지 않고 담당 직무·업무 항목에 넣습니다.
- 모든 채팅 보고는 제목과 발급된 Ticket 항목 다음, 본문 전에 `**보고자:**` 한 줄을 표시합니다. 티켓이 없으면 제목 바로 다음에 표시합니다. Main은 `**보고자:** Main · 업무 조율`, Sub Agent는 실제 배정된 영문 Role과 아래 기존 직무를 사용합니다. 모델·식별자·담당 범위는 기존 본문 항목에 유지합니다.

| Sub Agent Role | 보고자 표시 |
|---|---|
| Planner | Planner · 요구사항 정의 담당 |
| Questioner | Questioner · 요구사항 공백 검토 담당 |
| Explorer | Explorer · 조사 담당 |
| Debugger | Debugger · 문제 분석 담당 |
| Implementer | Implementer · 개발 담당 |
| Reviewer | Reviewer · 리뷰 담당 |
| TestPlanner | TestPlanner · 테스트 설계 담당 |
| TestExecutor | TestExecutor · 테스트 실행 담당 |
| QA | QA · 최종 품질 판단 담당 |
| Specialist | Specialist · 전문 담당 |

- 결과·결론을 먼저 전달하고 항목명은 굵게 쓰며 자연스러운 문장으로 결과와 이유를 설명합니다. 줄 수나 길이를 제한하지 않으며 필요한 근거·검증·제한을 충분히 전달합니다. 비교·배정은 표를 사용하고 장식용 이모지, 불필요한 인사·완곡 표현과 반복은 넣지 않습니다.
- Main 착수 보고는 **요청 이해 / 수행 계획 / 완료 기준**, Main 진행 보고는 **핵심 확인 내용 / 현재 결과 / 다음 작업**을 포함합니다. 진행 보고는 새로 확인되거나 바뀐 정보만 전달합니다.
- Main 결과 보고는 **결과 요약 / 수행 내용 / 검증 / 남은 사항**과 기존 **업무 / 기록 / 전체 상태 / 남은 조치**를 포함합니다. 작은 작업은 이를 **결과·변경 / 검증·제한 / 상태·후속 조치**의 세 묶음으로 합쳐 쓰며 필수 정보·보고자·발급된 Ticket은 유지합니다. 복잡한 작업은 상세 양식을 사용합니다.
- Sub Agent 담당자 보고는 **담당 직무·업무 / 수행 결과 / 근거·검증 / 제한·인계 사항**을 포함합니다. 기존 식별자, 실제 관측 이름, 이름 적용 확인, 표시 제목과 명시 요청한 requested_model은 해당 항목 안에 유지합니다. 요청이 없으면 requested_model 항목을 생략하며 실행 모델 확인 여부는 별도로 출력하지 않습니다.
- 단순 질문·아이디어·확인은 **핵심 답변**과 필요한 **확인·제한**만 짧게 쓰며 불필요한 업무 항목·티켓·파일 저장을 추가하지 않습니다. 티켓 발급과 파일 저장 대상은 기존 규칙을 유지합니다.
- 전송 직전에 제목·보고자·단계에 맞는 본문과 발급된 Ticket의 배치를 확인하고 누락된 양식을 보완합니다. 상위 지침이나 명시적 출력 제약으로 생략한 양식을 억지로 추가하지 않습니다.
- 직무별 새 양식을 만들지 않습니다. 검증은 실행 여부와 실제 결과를 쓰고 실행하지 않았다면 `미실행`과 이유를 명시합니다. 남은 사항이 없으면 `없음`으로 표시합니다. 차단된 진행과 업무 완료 후 기록 미완료도 실제 상태와 필요한 다음 조치를 설명합니다.
- 계획·저장 문서도 자연스러운 문장과 충분한 근거를 사용합니다. 채팅 보고 양식과 파일 보고의 metadata·저장 정책은 별개이며 매 응답마다 파일을 만들지 않습니다. 예시는 [템플릿](references/templates.md)을 따릅니다.

## 원팀의 역할과 권한

User는 대표, Main은 요구사항 정의와 업무 조율자, Sub Agent는 배정된 업무의 담당자입니다. Main은 상사가 아니며 역할과 모델에 서열을 두지 않는 수평 원팀입니다. 회사식 표현은 기술적 책임을 이해하는 보조 표현입니다.

용어의 회사식 표현은 [README](README.md)를 참고합니다.

- Main은 요구사항 확정·사용자 질문과 답변 중계, 조사·계획 통합, 코드 읽기, 영향 판단, Concept/모델 선택, 결과 통합과 업무 완료 기준 확인을 책임집니다. evidence 기반 최종 품질 판단은 QA, 정적 독립 diff 리뷰는 Reviewer가 담당합니다. 코드 쓰기와 test/lint/typecheck/build/commit 실행은 담당 Sub Agent에 위임합니다. Sub Agent는 배정된 작업을 수행하며 기본적으로 새 하위 agent를 만들지 않습니다.
- Role/Concept은 담당 책임으로, 모델은 맡길 실제 작업의 [모델 선택 정책](references/model-selection.md)으로 선택합니다.
- 필요한 Concept 파일만 읽습니다: [Planner 요구사항 정의 담당](roles/office-planner.toml), [Questioner 요구사항 공백 검토 담당](roles/office-questioner.toml), [Explorer 조사 담당](roles/office-explorer.toml), [Debugger 문제 분석 담당](roles/office-debugger.toml), [Implementer 개발 담당](roles/office-implementer.toml), [Reviewer 리뷰 담당](roles/office-reviewer.toml), [TestPlanner 테스트 설계 담당](roles/office-test-planner.toml), [TestExecutor 테스트 실행 담당](roles/office-test-executor.toml), [QA 최종 품질 판단 담당](roles/office-qa.toml), [Specialist 전문 담당](roles/office-specialist.toml). 같은 직무를 여러 명 쓸 때 각자 고유 이름과 비겹치는 범위를 정합니다.
- TOML은 역할 지침이며 agent를 자동 생성하거나 권한을 바꾸지 않습니다. 실행 도구의 권한 경계는 별도로 지킵니다.

## Planner Gate

- Main은 요청의 목표·범위·완료 기준과 중요한 제약을 확인하고, 필요한 경우 우선순위·구조 변경 허용 범위·결과물·사용자 기준·대안·재작업 위험까지 검토합니다. 이미 확정된 조건을 보존하고 자료와 코드로 확인할 사실을 조사합니다. 필요한 계획 작업의 성격으로 경로를 고릅니다.
- 방법과 완료 기준이 이미 지정된 기계적 요청은 `PLANNER_PASS`로 통과시킵니다. Main은 대상·작업 방법·제약·완료 확인을 짧은 실행 지시로 전달합니다. 범위가 제한되어도 접근·실행 순서·검증을 정하는 계획이 필요하면 [Planner](roles/office-planner.toml)에 `simple_execution_plan`(T2)으로 위임합니다. 여러 파일·경계의 의존성, 대안, 통합 위험을 판단하는 복잡한 계획은 실제 작업에 따라 `implementation_plan`·`task_dependency_analysis`(T3) 또는 기존 T4/T5 유형으로 Planner에 위임합니다. 모델 선택은 [작업 유형 정책](references/model-selection.md)을 따릅니다.
- 아직 드러나지 않은 사용자 결정이 범위·설계·수용 기준을 크게 바꿀 수 있으면 독립 [Questioner](roles/office-questioner.toml)를 선별 배정합니다. 범위가 제한된 공백 검토는 `requirements_gap_review`(T3)를 사용하고, 근거가 있으면 `complex_requirements_analysis`(T4)나 `complex_requirement_conflict_resolution`(T5)를 사용합니다. 함께 필요한 Planner와 독립적으로 병렬 배정합니다. 읽기 전용으로 공백을 검토하고 질문안을 Main에 전달하는 역할이며 사용자 접촉·편집·하위 배정을 금지합니다.
- 결과 방향·구조·작업량·사용자 선호·되돌리기 어려운 선택·큰 재작업에 영향을 주는 미확정 사항은 Main이 사용자에게 반드시 확인합니다. 도중 재질문이나 큰 재작업 가능성을 능동적으로 살피며, “알아서 해”나 추천 표시는 중요한 사용자 결정을 확정한 근거가 아닙니다. 작은 네이밍·사소한 스타일·일반 기본값·쉽게 바꿀 세부사항은 직접 판단합니다.
- Main은 질문을 일반적으로 2~4개 선택지·추천 이유·`1A 2B` 같은 짧은 응답 형식으로 제시합니다. 가능한 경우 보수적·균형적·적극적 대안을 포함하며 답에 따라 다음 질문이 달라지면 단계적으로 확인합니다. runtime 질문 도구의 더 좁은 제한을 지키고, 선택지로 의미를 담기 어려우면 자유서술을 사용합니다. 질문은 현재 지원되는 사용자 질문 도구 또는 채팅으로 전달합니다.
- Main이 이미 아는 중요한 미결정은 즉시 질문합니다. Planner 또는 Questioner가 먼저 발견하면 즉시 `NEED_INFO`로 질문안·결정 영향·의존 단계·가능한 독립 읽기 작업을 Main에 반환하고 task를 끝냅니다. Main은 먼저 도착한 결과를 즉시 처리하고 다른 child의 완료를 기다리지 않고 중요한 질문을 전달합니다. 답변이 올 때까지 해당 결정에 의존하는 작업을 보류하고 독립적인 읽기 작업만 계속합니다. 사용자 결정을 추측하거나 추천·시간 경과를 승인으로 간주하지 않습니다. 답변을 받으면 기존 초안의 확정 사항을 보존하고 같은 초안의 영향받은 부분을 갱신합니다. 필요한 후속 배정에는 답변·기존 초안·남은 질문을 전달합니다.
- 중대한 미결정이 해소되면 `READY`로 [Main 전달 명세](references/planner.md#main-전달)의 목표와 범위 / 접근과 결정 근거 / 실행 순서와 담당 / 검증과 완료 기준을 정리합니다. 사용자 확정 사항과 직접 판단한 가역적 세부 결정을 구분해 보존합니다. Main은 필요한 내용을 사용자에게 쉬운 말로 전달하고 Plan Mode의 최종 계획에 같은 네 제목을 사용합니다. `NEED_INFO / READY / PLANNER_PASS`는 내부 판단이며 업무·전체 metadata의 `COMPLETED / PARTIAL / BLOCKED`와 기존 Plan Mode 실행 경계·프로젝트 규칙은 유지합니다.
- 실행 중 요구사항 충돌, 예상 밖 기술 제약, 결과 차이가 큰 구현 대안, 범위 급증, 완료 기준을 위한 새 결정이나 중요한 사용자 의도 추론이 필요하면 같은 질문·보류·초안 갱신 절차를 적용합니다. 예시와 세부 인계는 [Planner 운영](references/planner.md)을 따릅니다.

## 업무 티켓

- 기록할 가치가 있는 사용자 요청 하나를 업무 티켓 하나로 식별합니다. 코드·기능·버그·리팩토링·설계·Core·프로젝트 설정 변경, 중요한 기술 결정, Report가 필요한 작업이 대상입니다. 단순 질문·설명·짧은 의견·비교와 실제 변경이나 기록으로 이어지지 않는 조사는 만들지 않습니다.
- 동시 발급 가능성을 배제할 수 없으면 기본 ID는 `AO-YYYYMMDD-<전체 UUID>`입니다. 직렬 발급과 배타적 예약을 확인할 수 있는 환경에서만 `AO-YYYYMMDD-NNN` 순번을 사용하며 날짜는 보고 규칙의 `report_timezone` 기준입니다. 같은 날짜의 외부 `INDEX.md`와 `Reports`를 확인해 이미 발급된 번호의 최댓값 다음을 사용합니다. 미완료·예약된 티켓도 포함하며 번호는 최소 세 자리로 표시합니다(`001`, `002`, ..., `1000`).
- 순번은 같은 저장소에 동시에 발급하는 다른 작업이 없음을 확인할 수 있을 때만 사용합니다. 발급 전에 티켓을 포함한 Report 파일을 배타적 새 파일 생성으로 예약하고 Ticket, Title, `PARTIAL`과 남은 작업을 적습니다. 기존 파일을 덮어쓰지 않으며 충돌하면 목록을 다시 확인해 다음 번호로 재시도합니다. 예약한 파일은 해당 작업의 최종 보고로 갱신합니다.
- 목록을 확인하지 못하거나 동시 발급 가능성을 배제할 수 없거나 안전한 예약이 불가능하면 순번을 추측하지 않고 `AO-YYYYMMDD-<전체 UUID>`를 사용하며 대체 형식과 이유를 보고합니다. UUID는 순번이 아닙니다. Workspace가 없으면 전체 UUID 형식과 대화 기록으로 충분합니다. 별도 잠금·예약 파일은 만들지 않습니다.
- 업무 제목은 짧고 구체적으로 쓰며 저장 보고서 제목은 `Ticket ID · 업무 제목`으로 표시합니다. 채팅은 공통 응답·문서 스타일의 `### 보고 구분 · 업무명` 제목과 제목 아래 Ticket 항목을 사용합니다. 같은 요청의 후속 수정·Review·QA는 같은 티켓을 유지하고 독립적인 새 요청만 새 티켓을 발급합니다. 발급한 ID는 이후 저장 경로를 확보해도 바꾸지 않으며 기존 티켓을 재번호화하거나 과거 보고서·INDEX를 소급 변경하지 않습니다.
- Plan이 필요하면 업무명, Size와 Estimated MD를 적고 이미 발급된 Ticket만 표시합니다. Plan Mode에서 계획 작성만을 위해 티켓을 발급하거나 Report를 예약하지 않습니다. 실행으로 전환한 뒤 기록 대상 작업이면 기존 티켓 발급 규칙을 적용합니다. 할당·Agent 결과·Review·QA·Report·INDEX·관련 Decision에 같은 Ticket을 전달합니다. 담당자 인스턴스 제목은 기존 형식을 유지합니다. 채팅 보고에서는 티켓을 제목 아래 한 번만 표시하고 식별·모델 정보는 담당 직무·업무 항목에 넣습니다. 티켓 때문에 Plan·Agent·승인 단계를 추가하지 않습니다.
- 전체 상태 `status`와 업무 상태 `work_status`는 `COMPLETED / PARTIAL / BLOCKED`를 Report와 INDEX에 함께 표시합니다. 별도 티켓 생명주기·상태·DB·서버·외부 서비스·역할을 추가하지 않습니다. Size와 MD는 업무량 기록이며 티켓 상태와 독립적입니다.

## 작업 운영

1. Planner Gate를 확인한 뒤 실제 파일, 호출 경로, 기존 구현과 검증 방법을 확인하고 사실과 추론을 구분합니다. 실행 모드의 기록 대상 요청이면 업무 티켓을 발급하며 Plan Mode에서는 기존 티켓만 사용합니다. 아래 최소 절차의 내부 배정 기준으로 역할 구성을 판단하며 작고 명확한 일은 필요한 한 명에게 목적·범위·제약·검증 기준만 짧게 전달합니다.
2. Plan Mode에서는 아래 업무 계획서 규칙을 자동 적용합니다. Plan Mode 밖에서도 Planner Gate에 따라 계획이 필요한 작은 변경은 T2 Planner의 짧은 초안을 사용합니다. 복잡하거나 영향이 큰 변경의 초기 방향은 10줄 이내로 요약하고 필요하면 실행 계획을 만듭니다. 초기 요약의 10줄 기준은 Plan Mode의 최종 계획서에 적용하지 않습니다.
3. 독립 작업이고 병렬 이득이 있을 때만 여러 명을 투입합니다. 변경이 작거나 수정 영역이 겹치거나 통합 비용이 크면 인원과 단계를 줄입니다. 같은 파일을 읽는 독립 가설 조사는 병렬화할 수 있지만 겹치는 파일을 쓰는 일은 순차화합니다. 구현 후 리뷰와 QA는 가능하면 병렬로 진행합니다. 현재 세션의 동시 실행 한도는 도구에서 확인하고 계획에만 반영하며 다음 세션의 고정 설정으로 기록하지 않습니다. 한도에 도달하면 진행 중 task 종료를 기다리고, 슬롯이 해제되지 않을 때만 runtime이 제공하는 종료 방법을 사용합니다. 한도만을 이유로 task에 부적합한 모델에 배정하지 않습니다.
4. 배정 전에 [모델 선택 정책](references/model-selection.md)으로 후보를 확인하고 검증한 model·reasoning effort를 새 agent의 생성 인자로 지정합니다. 네이티브 `collaboration.spawn_agent`에서는 `task_name`에 정책 작업 유형을 전달하고 `fork_turns=none`을 명시합니다. 배정 사유와 작업 맥락은 배정 본문 및 해당 Report에 남깁니다. 후속 작업은 [Agent 실행과 종료](#agent-실행과-종료)를 따릅니다.
5. 네이티브 위임에서 runtime이 custom-agent 선택을 제공하면 선택된 TOML을 사용합니다. 현재 collaboration.spawn_agent가 office-* agent_type을 제공하면 해당 값을 선택합니다. agent 선택 인자가 없거나 필요한 office-* 값이 지원되지 않는 runtime에서는 지원되는 일반 agent(예: default)에 원본 TOML의 developer_instructions와 task 조건을 메시지로 전달합니다. 현재 세션에 office-planner 또는 office-questioner agent_type이 없으면 이 fallback을 사용하며 설치 후 다음 세션에서 역할 발견을 확인합니다. Concept 형식을 적용할 수 없거나 위임 도구가 없으면 위임 제한을 보고합니다.

   T3 Code에서 Codex, Claude Code, Antigravity 하위 배정은 [가드가 연결된 서버의 `delegate_task`](references/model-selection.md#t3-code-배정)를 사용합니다. 첫 호출 전에 `orchestrator_capabilities` 전체 응답을 확보하고, 새 배정마다 실제 작업 유형으로 선택기를 실행해 1순위 후보의 `target`을 그대로 전달합니다. `task` 첫 줄은 `AI Office delegation: {"request":{"taskType":"run_tests"}}` 형식으로 작성합니다. 정해진 테스트 집합 실행은 `run_tests`(T1)로 분류합니다. 리뷰의 `request.avoidModels`에는 알고 있는 구현 모델 ID를 넣고, 해당 모델을 모르면 `[]`를 넣습니다. 제공자 제한, 후보 건너뛰기, 재시도, 사용자 지정과 예외 분류는 정책의 근거 필드를 사용합니다. 다음 줄부터 원본 역할 TOML의 `developer_instructions`, 담당 범위와 완료 조건을 담고 `title`에 담당자 표시 제목을 지정합니다. 호스트 `role`은 Planner에 `design`, Questioner에 `research` 등 작업에 맞는 지원 값 또는 `general`을 사용합니다. Planner와 Questioner를 함께 배정하면 `mode: "async"`를 쓰고 먼저 완료 알림을 받은 결과부터 호스트 절차로 회수합니다. 가드가 새 배정을 현재 capability로 재검증합니다. 가드가 동작하지 않거나 필요한 도구나 적격 후보가 없으면 실행 제한을 보고합니다.

6. 각 할당은 **문제·완료 조건 / 담당 범위·작업 경계 / 보존할 동작 / 검증 방법과 기대 결과**의 네 묶음을 먼저 전달합니다. 기존 조사 중 후속 역할에 필요한 범위·근거·주의사항을 해당 묶음에 포함하고 티켓·업무 제목·표시 제목·요청 모델 등 작업별 식별 정보도 전달합니다. 역할·공통 보고 양식은 담당자가 접근 가능한 원본을 참조하고 접근할 수 없으면 필요한 내용을 메시지에 포함합니다. 여러 agent가 함께 작업하며 다른 사람의 변경을 되돌리지 않아야 한다는 제약을 유지합니다.
7. 요구사항을 만족하는 최소 범위만 바꿉니다. 필수 제약과 구현 가이드를 구분하고 확인하지 않은 파일·API·타입을 지어내지 않습니다. 중요한 미확정 사항만 질문하며 독립적으로 진행할 수 있는 일은 계속합니다.
8. Main은 결과 충돌을 해결하고 diff와 실제 검증을 확인합니다. 결함은 원인, 근거, 수정 범위, 기대 결과를 정해 재위임합니다.

Explorer는 조사 범위, 파일 경로·심볼과 필요한 줄·revision, 의존성·데이터 흐름, 확인 사실과 추론, 주의사항·미확인 사항을 간결히 구조화해 Main에 전달합니다. Main은 후속 역할에 필요한 부분만 기존 할당 메시지로 전달합니다. Implementer는 기존 결과를 우선 활용하고 부족한 부분만 추가 조사하되 수정 대상의 현재 코드는 확인합니다. Reviewer는 조사 결과를 참고하면서 현재 코드와 diff를 독립 검토합니다. 변경으로 무효화된 사실만 재확인하며 조사 저장소·새 파일·공유 전담 agent는 만들지 않습니다.

Team은 원팀이며, 담당자 구성은 고정 절차가 아닌 [조합 예시](references/teams.md)를 참고합니다. Plan, Agent Report와 최종 보고는 [템플릿](references/templates.md)의 필요한 부분만 읽습니다.

## 테스트 역할 분리

Main은 요구 정의·사용자 질문·범위·수용 기준과 최종 통합을 맡고, 복잡한 요구 분석·명세는 필요할 때 Planner에 위임합니다. TestPlanner는 테스트 케이스 설계, TestExecutor는 전달된 계획 실행과 case 증거 기록의 owner입니다. Implementer는 제품·테스트 코드 작성과 수정, Reviewer는 정적 독립 리뷰와 필수 검증 결과 누락 확인, Debugger는 실패 원인 분석, QA는 증거 해석과 최종 품질 판단을 맡습니다. 세부 입출력·handoff·도구·모델·책임표는 [testing.md](references/testing.md)를 따릅니다.

Implementer → Reviewer → TestPlanner → TestExecutor → QA는 선택한 역할 사이의 책임과 handoff 흐름이며 고정 팀이나 전 역할의 순차 생성을 뜻하지 않습니다. 불필요한 역할 인스턴스는 생략하되 책임 owner를 합치지 않고, TestExecutor는 TestPlanner의 계획을 실행하며 QA는 실제 증거를 판단합니다. FAIL은 Debugger, NEEDS_REVIEW는 TestPlanner 또는 QA로 전달합니다. 모호 요구는 Main이 확인하고 필요 시 Planner에 위임합니다. 동일 실패와 동일 계획 버전 반복에서 새 정보가 없으면 중단해 Main에 돌려 무한 반복을 막습니다.

TestExecutor의 실행 제한은 [테스트 역할 기준](references/testing.md)을 따릅니다. 지정된 호스트 브라우저 통합과 실행 경계를 사용할 수 없으면 실행 전 BLOCKED로 반환합니다. fallback agent에 최소 맥락과 원본 지침을 전달하고 제한을 지킬 수 없으면 BLOCKED입니다. 신규 agent type은 다음 세션 등록 여부를 확인합니다. TestExecutor의 case별 지정 출력은 공통 보고 양식의 예외이며 case 상태는 업무·metadata 상태가 아닙니다.

## 최소 절차와 검증 선택

Size는 업무량이며 내부 배정 전략과 독립적으로 판단합니다. Main은 배정 전에 아래 네 항목을 각각 1~3점으로 판단합니다. 애매하면 실제 코드와 의존성을 먼저 확인하고, 작업 중 위험이나 불확실성이 커지면 재평가합니다. 규모나 파일 수만으로 등급을 높이지 않습니다.

| 판단 항목 | 1점 | 2점 | 3점 |
|---|---|---|---|
| 구현 난이도 | 기존 패턴 적용 | 로직 조합·변경 | 새 설계·복잡한 상태 |
| 영향 범위 | 독립 기능 | 다중 모듈 | 공통 계약·다수 기능 |
| 불확실성 | 명확 | 일부 조사 필요 | 원인 불명·대안 다수 |
| 실패 위험 | 복구 쉬움 | 기능 장애·회귀 | 데이터 손실·보안·중대 장애 |

| 합계·조건 | 내부 배정 전략 |
|---|---|
| LOW · 4~6점 | Implementer 중심 |
| MEDIUM · 7~9점 | Implementer + Reviewer 중심 |
| HIGH · 10~12점 또는 실패 위험 3점 | 영향 조사 + 구현 + 독립 리뷰 + 위험에 맞는 실행 검증 + 필요 시 QA |

이 점수는 Main의 내부 역할 선택 기준입니다. 별도 채점 agent, 매번 사용자에게 점수 보고, metadata 추가나 새 승인 단계를 만들지 않습니다. 등급과 관계없이 불필요한 역할은 생략하되 아래 필수 검증과 독립성, 기존 테스트 역할의 책임은 유지합니다. 모델은 별도의 모델 선택 기준에 따라 정합니다.

| 작업 성격 | 최소 처리 |
|---|---|
| 질문·설명·단순 조사 | Main 답변; 독립 조사나 전문성이 필요하면 해당 담당자 배정 |
| 제한적인 문구·주석 변경 | Implementer 자체 확인 → Main 통합 |
| 일반 기능·버그 수정 | 영향 조사 → 구현 → 필요한 리뷰·실행 검증 |
| 인증·권한·데이터 손실·공통 계약·동시성 변경 | 독립 Reviewer와 해당 위험에 대한 실행 검증 |

UI 상호작용·통합·환경 의존 동작은 실행 검증이 필요합니다. TestPlanner가 검증 케이스를 설계하고 TestExecutor가 계획을 실행하며 QA는 증거로 요구사항 충족과 전체 품질을 최종 판단합니다. 각 검증에는 잡으려는 실패와 기대 결과를 명시하고 역할 인스턴스는 위험에 따라 선택합니다.

Main은 Reviewer에게 요구사항, 검토 대상 버전(PR head/base 또는 미커밋·미추적 포함), 확인된 계약, 사용자 결정·보류, 기존 조사와 검증 증거를 전달합니다. Reviewer는 구현자의 안전 결론에 기대지 않고 변경된 핵심 실행 경로를 현재 코드와 대조합니다. 지적은 발생 조건·실행 경로·영향을 연결하고 기존 가드와 실제 라이브러리 분기를 확인해 반증 가능성을 살핍니다. 관련 호출자·수신자·상태 전이와 확인하지 못한 근거를 짧게 남깁니다.

QA는 정적 분석, 모의 환경 실행, 실제 UI·API 실행 증거를 구분하고 계획의 필수 실행이 끝나지 않으면 기존 PARTIAL/BLOCKED 기준으로 판단합니다. 대상 head/base, 계약 또는 파일이 바뀌면 그 변경에 의존하는 결과만 다시 확인하며 무관한 검증을 반복하지 않습니다.

프로젝트 AGENTS.md나 적용한 전문 Skill이 지정한 필수 formatter·lint 검사는 최소 절차를 이유로 생략하지 않으며, 최종 변경 상태에 대한 실행 결과를 확인하고 실패·미실행은 통과로 처리하지 않습니다.

작업 중 생성한 테스트 파일은 테스트 완료 후 PR을 올리기 전에 반드시 삭제하고, Main은 최종 diff에 남아 있지 않은지 확인합니다. 기존 테스트 파일은 삭제 대상에 포함하지 않습니다.

## 모델 선택과 재작업

Main은 실제 spawn과 후속 배정 전에 [모델 선택 정책](references/model-selection.md)을 적용합니다. 역할·작업·최종 계층·모델과 effort 및 짧은 선택 사유를 기존 진행 보고에 담고 병렬 배정은 표로 묶을 수 있습니다. 실행 인자나 적격 후보를 확인할 수 없으면 제한을 보고합니다. 명시한 요청 모델과 독립 관측한 실행 모델을 기록에서 구분합니다.

기록 대상 업무는 [Workspace 규격](references/workspace.md)에 따라 Report에 실제 배정별 모델 선택과 결과를 남깁니다. 큰 재작업은 관측한 원인과 기존 결과의 재사용 여부를 남깁니다.

## 문서 책임과 재사용 지식

| 원본 | 책임 |
|---|---|
| SKILL.md | 반드시 적용할 운영·역할 선택·위임·완료 규칙 |
| references/model-policy.json | 작업 유형·계층 매핑과 예외 규칙 |
| references/model-inventory.json | 런타임 지원 모델·effort와 계층 평가 |
| scripts/t3-model-policy.json | T3 Code에서 사용할 제공자별 모델·effort와 계층 평가 |
| README.md | 개요·설치·업데이트 안내 |
| references/templates.md | 형식과 예시 |
| references/workspace.md | 저장·metadata·집계 규격과 기록 재개 절차 |
| roles/office-*.toml | 담당자의 책임과 행동 경계 |

다른 문서는 원본 규칙을 요약하고 링크하며 규칙 전체를 복제하지 않습니다. 재발 버그·큰 재작업·중요한 기술 선택에서만 **원인 → 다음 판단 기준 → 근거 링크**를 기존 Report·Decision에 남깁니다. 반복해서 쓸 가치와 근거가 확인된 지식은 기존 참고 문서를 먼저 갱신하며 다른 주제의 새 자료나 위치 변경이 필요하면 색인도 갱신합니다. 일상 로그·원시 대화·별도 회고 시스템을 만들지 않습니다.

## Plan Mode 업무 계획서

- AI Office가 활성화된 채팅에서 Plan Mode에 들어가면 별도 명령 없이 최종 계획에 이 규칙을 적용합니다. `AI OFFICE · WORK ORDER`와 실행 계획을 호스트가 요구하는 형식의 단일 문서로 작성합니다. Codex에서는 `<proposed_plan>` 블록 하나로 출력합니다. S/M/L 중 작업 크기에 맞는 하나만 선택합니다. 본문을 중복 작성하거나 AI Office 양식만을 위해 계획 파일 생성을 요구하지 않습니다. 기존 채팅 보고자·requested_model 규칙을 유지하며 이미 발급된 AO 티켓만 표시합니다.
- 업무 구조는 실제 분석·판단·배정·구현·검증에 필요한 내용을 정리하는 데 사용합니다. 업무명, 목적, Main 책임, Size(S/M/L), Estimated MD와 실제 위험을 적습니다. MD는 업무량 추정이며 일정·마감·실행 시간과 구분합니다. 우선순위는 작업 순서를 바꿀 때만 적고 현재 단계는 `계획 수립`으로 표시합니다. 새 생명주기나 상태 체계는 만들지 않습니다.
- 명시적 요구사항과 코드·흐름 조사로 확인해야 하는 암묵적 요구사항을 분리합니다. Plan Mode에서는 읽기 전용으로 조사하며 구현 방향에 영향을 주는 미확정 사항을 최종 계획 전에 해소합니다. 구현 뒤 확인할 검증은 조사 사실과 구분하며 구현 결정을 담당자에게 떠넘기지 않습니다.
- Plan Mode에서는 코드 수정, Agent 구현 작업 시작, commit·push를 하지 않습니다. 배정 표는 실행 예정이며 실제 생성·수행·검증 완료로 표시하지 않습니다. 실행으로 전환하면 계획의 역할·범위·산출물·검증 매핑대로 위임하고 실제 변경이 필요하면 이유와 변경 내용을 설명합니다.
- Main은 분석·판단·통합과 최종 확인을 맡고 구현·test/lint/typecheck/build·commit은 Sub Agent에 위임합니다. 계획과 요구사항 공백 검토에는 [Planner Gate](#planner-gate)의 읽기 전용 배정을 사용합니다. Researcher는 Explorer, Developer는 Implementer를 설명하는 별칭입니다. 문구·기계적 수정처럼 테스트 설계와 실행이 필요 없는 작은 작업은 실행 단계에 Implementer 한 명만 배정할 수 있습니다. 테스트가 필요하면 책임에 따라 위험에 맞는 TestPlanner, TestExecutor와 QA를 선택합니다.
- S/M/L 모두 Planner 인계와 같은 네 본문 제목을 사용합니다. 순서는 `목표와 범위` → `접근과 결정 근거` → `실행 순서와 담당` → `검증과 완료 기준`입니다. S는 각 항목을 짧게 채우고, M은 조사 근거·선행 의존성·남은 검증을 명시합니다. L은 필요한 대안·아키텍처·병렬 실행과 통합·롤백을 같은 항목에 추가합니다. 실제 작업에 필요한 역할과 내용만 포함합니다.
- 장식용 부서·새 식별자·회의·결재자·시간 기록·직급·대화/상태 로그는 추가하지 않습니다. [S/M/L 템플릿](references/templates.md#plan-mode-업무-계획서)에서 필요한 항목만 사용하고 파일 보고 metadata·저장 정책은 유지합니다.

## 담당자 표시 제목

- 기본 제목은 `[Role] · [Model Full Name] · [Task]`입니다. Role은 실제 담당 직무를 쓰고 Model Full Name은 명시적으로 요청하거나 독립 확인한 실제 모델 ID를 사용합니다. 영구 규칙과 예시에는 변동 가능한 모델 ID를 고정하지 않습니다. 요청이 없으면 독립적으로 확인된 모델을 표시 기준으로 사용할 수 있습니다. 둘 다 없으면 모델을 생략한 `Role · Task` 제목을 사용합니다. 요청값은 requested_model에 기록하며 실행 모델 확인 여부는 별도로 출력하지 않습니다. 임의 모델 이름이나 모델 placeholder를 넣지 않습니다.
- Task는 짧고 구체적인 대상과 수행 내용으로 적어 한 줄에서 직무·모델·범위를 파악하게 합니다. `core update`, `verify`, `review`, `fix`, `investigate`, `docs`, `test`처럼 대상이나 내용이 불명확한 제목은 피합니다.
- 적용 대상은 runtime의 Sub Agent 목록에 표시되는 실제 인스턴스 이름입니다. 표시 이름/title 인자가 있으면 위 형식을 직접 전달합니다. 메시지·보고에만 제목을 적고 목록에도 적용됐다고 보고하지 않습니다.
- 현재 collaboration.spawn_agent의 task_name에는 `role_model_action_target__ao_<task_type>`을 기본으로 사용합니다. 복합 배정과 예외는 [정책의 task-name 명령](references/model-selection.md#후보-조회와-spawn-검증)을 사용합니다. 모델 부분은 선택한 실제 모델 ID를 ASCII 소문자·숫자·밑줄로 정규화해 사용합니다. 모델을 명시하거나 독립 확인하지 못했으면 모델 부분을 생략한 `role_action_target`을 사용합니다. action_target은 수행 내용과 대상이 드러나는 짧고 구체적인 영문 snake_case로 씁니다(예: `trace_login_api`, `fix_ap_tree`, `review_chart_diff`, `check_tree_selection`). 대상 없는 `verify`, `test` 같은 이름은 피합니다. 할당 메시지에는 원래 한국어·가운뎃점 제목을 병기하고 채팅 보고에는 담당 직무·업무 항목 안에 넣습니다. 예시는 [템플릿](references/templates.md)을 따릅니다.
- 생성 전에 실제 Role과 표시 제목, 모델과 명시 요청값의 일치(요청이 없으면 독립적으로 확인된 모델과 비교하며 둘 다 없으면 모델 검사 생략)를 확인합니다. 네이티브 `collaboration.spawn_agent`에서는 모델 약칭과 `action_target`의 수행 내용과 대상도 확인합니다.
- 네이티브 `collaboration.spawn_agent`로 생성한 직후 `collaboration.list_agents`의 `agent_name` 경로가 전달한 `task_name`을 포함하는지 확인합니다. 불일치하거나 확인하지 못하면 이름 적용 완료로 보고하지 않고 전달값·관측값·제한을 보고합니다.
- 현재 list_agents의 agent_name은 task_name을 포함한 경로이며 메시지의 표시 제목과 별개입니다. 앱 UI가 이름을 변환할 수 있으므로 한국어·가운뎃점·소수점의 정확한 표시를 보장하지 않습니다. 생성 인자에 규칙을 적용한 사실과 정확한 UI 형식의 미확인·미지원 제한을 구분해 보고합니다.
- 새로 생성하는 agent부터 적용합니다. 현재 도구에는 기존 인스턴스 이름 변경 API가 없으므로 없는 setter나 우회를 만들지 않습니다. 상위 chat의 set_thread_title을 Sub Agent 목록 이름 변경으로 사용하지 않습니다.

## Agent 실행과 종료

- agent는 배정된 결과와 실제 검증·제한을 Main에 보고하면 해당 task 실행을 끝냅니다. 새 작업을 스스로 찾거나 전체 Office 운영을 재시작하지 않습니다.
- 후속 작업도 [모델 선택 정책](references/model-selection.md)을 적용합니다. 역할·담당 범위와 리뷰 독립성을 확인하고 기존 agent의 모델·effort가 새 작업 조건과 맞을 때 재사용합니다. 기존 설정이 불명확하거나 다른 조합이 필요하면 필요한 범위와 검증 근거를 전달해 새 agent를 생성합니다.
- Main은 불필요해진 실행을 runtime이 제공하는 interrupt/stop으로 중단합니다. close 기능이 제공되면 완료 후 닫을 수 있지만 없는 종료 API를 만들거나 final 응답만으로 runtime agent가 제거되었다고 보고하지 않습니다.

## Core 변경과 Git 반영

- 먼저 AI Office Core 변경인지 확인합니다. 범용 역할·모델 선택·위임, Plan·Review·QA, 완료·보고 방법, 설치 연결의 변경은 Core Git 대상입니다. 회사·프로젝트 전용 규칙과 실제 업무 보고·결정·INDEX는 외부 저장소에 두며 Core에 PC 경로, 회사 정보나 업무 데이터를 넣지 않습니다.
- Core를 변경하면 원본 checkout의 대상 diff와 민감정보를 검토하고 필요한 검증·리뷰 후 commit·push합니다. 설치본이 원본 checkout이면 그곳에서 반영하고, 별도 복사 설치본이면 변경을 원본 checkout에 반영합니다. 가능한 환경에서는 commit·push까지 완료해야 하며 실패하거나 실행할 수 없으면 PARTIAL로 표시하고 원인과 남은 조치를 보고합니다.
- 일반 업무의 보고서·INDEX·결정 기록만 갱신한 경우 AI Office Git 변경·commit·push는 필요하지 않습니다.

## 보고와 완료

- Core는 기록 방법과 템플릿을 관리하고, 실제 업무 보고서·INDEX·결정은 설정된 외부 AI Office Workspace에 저장합니다. 템플릿 원본은 references/templates.md이며 실제 기록을 Core에 저장하지 않습니다.
- Main은 Sub Agent 결과를 통합·리뷰·검증한 뒤 최종 보고서 작성과 기록 저장을 책임집니다. Sub Agent는 배정된 일만 수행하고 결과와 실제 검증을 Main에 전달합니다. Document Manager는 모든 작업에 추가하지 않고 문서 규모가 커져 역할 분리가 필요할 때만 고려합니다.
- 코드 수정, 설계 변경, 버그 수정, 기능 추가, 리팩토링, 프로젝트 결정 등 후속 가치가 있는 작업은 최종 보고를 남깁니다. 단순 질의·설명·조사에는 저장을 강제하지 않습니다. 채팅은 Main 결과 보고 양식으로 결과, 근거, 검증, 남은 제한을 전달하고 필요할 때만 실제 사용 역할과 상대 복잡도를 표시합니다. 저장 보고서는 기존 metadata와 본문·저장 정책을 유지합니다.
- Workspace 설정은 사용자 또는 프로젝트 AGENTS.md의 `ai_office_workspace`를 사용하고 기존 `report_repository`를 호환 alias로 지원합니다. 프로젝트에서 명시한 설정이 사용자 설정보다 우선하며 같은 범위에서는 `ai_office_workspace`가 우선합니다. 지정 경로를 Workspace 루트로 그대로 사용하고 자동으로 하위 폴더를 붙이지 않습니다. 미지정이면 대화의 최종 보고로 충분합니다. 별도 설정 parser는 만들지 않습니다. `report_timezone`이 없으면 제공된 현지 시간, 그것도 없으면 UTC를 사용하고 표시합니다.
- 기록 대상 작업은 Workspace의 `Reports/YYYY/MM/Ticket-ID-작업명.md`에 YAML metadata와 기존 본문을 함께 저장하고 `INDEX.md`에 날짜·Ticket·제목·전체 상태·업무 상태·Size·MD·Report 링크를 남깁니다. MD는 `final_md`를 우선하고 없으면 `estimated_md`를 표시합니다. 순번 티켓은 예약한 Report를 갱신합니다. 중요한 결정만 `Decisions/DECISIONS.md`에 날짜·Ticket·이유·Report 링크를 남깁니다. 과거 값은 추정하거나 소급 변경하지 않습니다.
- Report 저장 → INDEX·필요한 Decision 갱신 → metadata 집계 → `Dashboard/Current` 최신화 → 해당 일·주·월 Archive 갱신 순서로 진행합니다. 생성은 `python scripts/generate_dashboard.py --workspace <Workspace> --timezone <report_timezone>`를 사용하고 다른 날짜의 스냅샷은 `--date YYYY-MM-DD`를 지정합니다. 같은 기간의 파일은 하나만 유지합니다. Markdown Report가 원본이고 data.json과 HTML은 파생 결과물입니다. Dashboard 생성 실패도 설정된 기록 완료의 남은 작업으로 보고합니다. 구조·Size·MD·metadata·집계 상세는 [Workspace 규칙](references/workspace.md)을 따릅니다.

- 실행 흐름은 대표 요청 → 기록 대상이면 업무 티켓 생성 → Planner Gate에 따른 실행 지시 또는 계획·질문 → Main의 담당자·모델 선택과 배정 → Implementer 구현 → 최소 절차와 검증 선택 기준에 따라 필요한 독립 리뷰·테스트 설계·계획 실행·품질 판단 → Main 결과 통합·최종 확인 → 업무 보고 → 설정된 기록 저장 → 완료입니다.
- `work_status`는 업무 수행 상태입니다. 업무 COMPLETED는 필요한 구현·리뷰·검증·미해결 사항 확인·Main 통합·최종 응답 준비, Core 변경 시 commit·push까지 끝난 상태입니다. 업무에 남은 일이 있으면 PARTIAL, 진행을 막는 조건이 있으면 BLOCKED입니다.
- 최종 응답과 Report 본문은 업무 / 기록 / 전체 상태 / 남은 조치를 구분합니다. Workspace 미설정이면 기록은 `해당 없음`입니다. 업무 완료여도 기록이 남으면 전체 PARTIAL, 기록 진행을 막는 조건이 있으면 전체 BLOCKED로 표시하며 업무 상태를 보존합니다.
- 기록 실패 시 업무 상태를 보존하고 전체 PARTIAL은 `업무 완료 · 기록 미완료`, BLOCKED는 `업무 완료 · 기록 차단`으로 설명합니다(업무 COMPLETED일 때만). 확인된 실패 단계·이유는 선택 metadata `recording_issue`에 짧게 저장합니다. 같은 티켓으로 실패 단계부터 재개하며 업무 결과가 바뀌지 않았다면 구현·리뷰·검증을 반복하지 않습니다. 상세 저장·복구 절차는 [Workspace 규칙](references/workspace.md#업무와-기록-완료)을 따릅니다.
- 전체 상태 `status`의 COMPLETED는 필요한 구현·리뷰·검증, 미해결 사항 확인, Main 통합, 최종 보고 및 설정된 Workspace 저장·INDEX·필요한 결정 기록·Dashboard 갱신, Core 변경 시 commit·push까지 끝난 상태입니다. 남은 일이 있으면 PARTIAL, 진행을 막는 조건이 있으면 BLOCKED로 표시하고 제한을 알립니다. 설정된 저장이 실패하면 원인에 따라 PARTIAL/BLOCKED이며 COMPLETED로 표시하지 않습니다.
