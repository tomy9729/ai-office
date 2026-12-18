# 역할별 병렬 배정 시범 운영

이 경로는 Codex, Claude Code, Antigravity CLI에서 조사 단계의 Explorer와 테스트 단계의 TestExecutor에만 적용한다. T3 Code와 다른 역할은 기존 배정을 유지한다. [정책](../config/parallel-policy.json)의 다른 역할 한도는 제안이며 활성화가 아니다. 시범 실행 중인 담당자는 최대 두 명이다. 리더가 직접 작업하면 그 리더도 작업자와 슬롯에 포함한다. 조율만 하는 리더는 작업자로 계산하지 않되 호스트 전체 동시 실행 한도에는 포함한다.

## 권한과 단계

Main은 필수 작업, 현재 단계와 버전, 의존성 및 범위를 확정한다. 필요한 서로 다른 조사나 승인된 테스트 case를 나누며 단순히 담당자를 늘리려고 결과를 중복하지 않는다. Main은 하나의 리더에게만 동일 역할의 명시된 task를 선택·배정하는 범위와 권한을 네이티브 프롬프트로 전달한다. 리더는 허용된 배정과 결과 수집만 수행하고 다른 단계·직무·사용자 승인·정책을 바꾸지 않는다. 도구가 없거나 상위 지침이 금지하면 Main이 같은 등록·선택·영수증·결과 규칙으로 직접 배정한다. Leaf는 다시 위임하지 않는다.

Main은 plan 요청에 고유 runId와 적용할 taskStages 배열(investigation, test 중 해당 항목)을 넣는다. 각 단계에서 spawn 전에 stage에 action: register, 전체 필수 tasks: [{taskId}], 같은 request와 선행 evidence를 전달한다. ID 집합은 해당 run·단계·버전에서 고정된다. 선행 단계가 아직 준비되지 않았다면 생성하지 않는다. 전체 필수 ID를 먼저 등록하고 한 번에 최대 두 작업만 실행한다.

등록 후 리더 또는 Main은 아래 입력을 만들고 node scripts/workflow/office.cjs parallel input.json을 호출한다. active는 후보와 기존 가드용 모델 인자이며 실행 영수증이 아니다. 호스트의 정상 네이티브 도구와 기존 가드를 사용한다. 접수 응답에서 실제 관측한 agent ID와 선택한 역할·tier·model을 Main에 전달한다. Main은 각 task에 stage의 action: receipt와 assignment: {taskId, attempt, role, tier, model, receipt: {stage, role, model, agentId, receiptId}}를 기록하고 해당 task 접수 결과와 선행 증거를 확인한다. receiptId는 해당 단계·버전·taskId·attempt에 고유한 실제 네이티브 접수 식별자다. 별도 호출 ID가 없으면 새 spawn에서 관측한 고유 agent 경로 또는 ID를 사용한다. 같은 actor를 재사용하려면 서로 다른 실제 호스트 호출 ID가 필요하며 이를 확인할 수 없으면 새 agent를 생성한다. 나머지가 queued여도 접수된 task는 진행할 수 있다. 전체 단계는 등록한 모든 task의 최신 시도와 해당 결과를 요구한다.

동기식 Claude Agent나 Antigravity invoke는 접수 정보가 결과와 함께 돌아올 수 있다. spawn 전 등록과 선행 조건을 확인하고, 응답을 받는 즉시 관측한 receipt를 기록한 뒤 결과를 반영한다. 응답 이전에 제공되지 않는 receipt를 leaf 시작 조건으로 기다리지 않는다. 접수 유실·실패는 실행과 부작용을 먼저 확인하며 다른 task ID로 조용히 다시 실행하지 않는다.

결과는 기존 evidence에 {taskId, attempt, receiptId, actor, version, eventId, status, proof, after, resolves}로 연결한다. actor는 실제 접수 agent ID, version은 현재 게이트 버전, after는 선행 이벤트, resolves는 실제 해결한 blocker다. 부분 결과·실패·대기 task를 성공으로 바꾸지 않는다. 테스트는 리뷰와 승인된 테스트 계획 뒤에만 시작하고 테스트와 QA 등 다른 단계는 겹치지 않는다. selector의 running/completed는 선택용 관측 정보이며 stage 영수증이나 완료 evidence를 대체하지 않는다.

## 선택 입력

모든 값은 실제 관측이나 승인된 문서에 근거해 작성한다. 선택기는 증거 문구의 사실성, OS 권한 강제 여부, 심볼릭 링크나 공유 외부 서비스의 alias를 조사하지 않는다. 경로는 실제 대상을 확인한 절대 경로로 쓰고 alias, DB, 포트, 브라우저 세션, fixture, 출력과 cleanup까지 포함한 공유 자원을 같은 resource ID로 기술한다. 모르면 실행하지 않는다. 파일 경로는 대소문자와 슬래시를 보수적으로 정규화하고 상위·하위 경로의 충돌을 검사한다.

~~~json
{
  "schemaVersion": 1,
  "runId": "run-2026-001",
  "stage": "investigation",
  "version": "plan-v1",
  "host": "codex",
  "authorization": {
    "version": "plan-v1", "evidence": "Main assignment reference",
    "prerequisitesEvidence": "current stage prerequisites checked", "noOtherStageActive": true
  },
  "slots": {"available": 2, "evidence": "observed host free slots"},
  "tasks": [{
    "taskId": "investigation-api", "role": "Explorer", "workType": "find_file_or_code",
    "state": "queued", "eligible": true, "eligibilityEvidence": "assigned read-only question",
    "operation": "find_api", "input": "api-module", "scopeEvidence": "repository path verified",
    "claims": [{"kind": "path", "id": "/repo/api", "mode": "read", "evidence": "read-only source"}],
    "dependsOn": [], "taskNameBase": "explorer_find_api",
    "model": {"request": {"taskType": "find_file_or_code"}}
  }, {
    "taskId": "investigation-ui", "role": "Explorer", "workType": "find_file_or_code",
    "state": "queued", "eligible": true, "eligibilityEvidence": "assigned separate question",
    "operation": "find_ui", "input": "ui-module", "scopeEvidence": "repository path verified",
    "claims": [{"kind": "path", "id": "/repo/ui", "mode": "read", "evidence": "read-only source"}],
    "dependsOn": [], "taskNameBase": "explorer_find_ui",
    "model": {"request": {"taskType": "find_file_or_code"}}
  }]
}
~~~

tasks는 등록한 모든 필수 작업을 포함한다. taskId는 고유하고 재시도나 선택 호출 사이에 유지한다. state는 queued, running, completed 중 하나다. 실행 중이면 observation: {version, evidence}와 실제 전체 claims를 유지하고 완료됐으면 result: {version, status, evidence}를 제공한다. status는 pass, fail, blocked, needs_review다. 선행 ID는 같은 목록에 있어야 하며 실제 pass일 때만 의존 작업을 선택한다. 실패했거나 버전·상태가 불명확하면 대기한다. slots.available은 전체 호스트에서 현재 더 생성할 수 있는 여유 슬롯이며 실행 중인 task는 별도로 포함한다. 0은 명시적 슬롯 부족이고 값이나 근거가 없으면 미확인으로 대기한다.

각 task에 eligible: true, 적격 근거, 작업 유형, 구체적인 operation·input, 범위 근거, claims와 dependsOn이 필요하다. Explorer는 read만 허용한다. read/read는 겹칠 수 있으나 어느 한쪽이 exclusive면 같은 자원 또는 상하위 경로가 충돌한다. 같은 operation과 input은 중복으로 대기한다. 명시적 읽기 전용 교차 확인은 두 task 모두 repeat: {kind: corroboration, group, evidence}를 제공할 때만 가능하다. 독립 담당자별 원자료와 결과를 보존한다.

model은 기존 select의 {request, inventory?, attempts?, exception?}이며 request.taskType은 task의 workType과 일치해야 한다. 사용자 지정과 승급·예외는 기존 증거 규칙을 따른다. 각 task를 기존 선택기로 평가한다. 강제 조건을 기존 경로에서 검증하지 못하면 대기한다. adaptive 모드는 기존 결정 ID와 같은 설정·상태 저장소 및 가드의 재검증이 필요하다.

modelPolicy.mode는 기본 same_preferred, 같은 프로필이 반드시 필요한 same_required, 작업별 per_task, 다른 모델이 필요한 independent 중 하나다. same_preferred는 기존 작업별 우선순위를 따르며 혼합 여부를 반환한다. same_required는 evidence를 요구하고 모든 등록 작업에 공통으로 적격하며 기존 pin 및 예외와 충돌하지 않는 model과 effort를 선택한다. 충족할 수 없으면 어떤 task도 시작하지 않는다. 실행 중 또는 완료 task에는 modelObservation: {model, reasoning_effort, version, evidence}를 전달하고 직렬 재호출에는 이전 결과의 modelPolicy.profile을 다시 제공한다. independent도 evidence와 서로 다른 선택 model이 필요하다. 이는 제공자나 실제 실행 모델의 독립 관측을 대체하지 않는다. Antigravity에서는 노출된 모델만 비교하며 내부 계층 effort는 전달하지 않는다. 반환한 profiles, mixed 및 선택 사유를 보관한다.

Codex는 hostArguments의 task_name, agent_type, model, reasoning_effort, fork_turns를 사용한다. Claude는 subagent_type, model, effort와 promptFirstLine을 사용한다. Antigravity는 선택된 TypeName의 설치된 role frontmatter가 모델을 정하고 promptFirstLine을 사용한다. 본문에는 기존 역할 지침·업무 범위·완료 조건과 필요한 최소 근거를 넣는다. 선택 결과는 실제 실행 모델 관측이나 시스템 권한의 증거가 아니다.

속도만을 위한 분할에서 신뢰할 만한 추정이 있으면 estimate에 serialSeconds, parallelExecutionSeconds, preparationSeconds, integrationSeconds, evidence를 넣는다. 전체 준비·통합 시간을 포함한 절감이 60초 이상이면서 직렬 추정의 20% 이상일 때 동시 실행한다. 추정이 없으면 적격 조건이 확인된 최대 두 작업을 허용하고, 추정이 불완전하거나 기준 미달이면 한 작업씩 진행하며 이유를 표시한다. 독립 검증이나 계획된 반복이 명시적으로 필수면 purpose: required_validation과 purposeEvidence를 쓰고 비용만으로 필수 범위를 제거하지 않는다. 기본 purpose는 speed다.

## 테스트 계획과 순서

stage: test에서는 현재 변경 버전과 선행 리뷰를 확인한 승인된 testPlan을 제공한다. 실제 TestPlanner 계획의 id, version, workVersion, approvalVersion, approvalEvidence, reviewEvidence, 전체 order, cases, parallelGroups, repetitions를 반영한다. cases는 각 id, 그 case의 claims, case별 isolationEvidence를 포함한다. parallelGroups 및 repetitions는 각각 {id, caseIds, evidence} 배열이고 없는 목록은 빈 배열이다. 각 task의 caseIds는 계획 순서이며 전체 task가 모든 case를 정확히 한 번씩 분담해야 한다. 각 case의 claims는 담당 task의 claims에 포함되어야 한다.

서로 다른 task의 case가 같은 승인된 parallelGroups에 모두 포함되지 않으면 계획 순서대로 선행 task의 pass를 기다린다. 공유 자원·경로 충돌은 그룹 승인보다 우선한다. 같은 operation/input의 테스트 반복은 두 task에 repeat: {kind: planned_repetition, group, evidence}를 적고 계획의 같은 repetitions 그룹에 각기 다른 case ID를 포함해야 한다. 브라우저 경계와 case 결과 형식은 [테스트 규칙](testing.md)을 유지한다.

## 결과와 유지

선택 결과는 runId, stage, version과 active, queued, running, completed를 반환해 모든 ID를 보존한다. ID 정렬은 결정적이다. queued의 reasons와 mode·explanation에서 슬롯, 의존성, 범위, 충돌, 중복, 비용, 모델 및 승인 제한을 확인한다. 어떤 사유도 필수 작업의 삭제나 완료를 의미하지 않는다. 범위가 안전하지 않은 경우 이전 절차로 돌아가더라도 동일 ID와 승인된 전체 범위를 순차적으로 계속 처리한다. 각 재호출 전에 실제 상태와 호스트 슬롯을 새로 확인하고 접수 유실 시 중복 실행 여부부터 확인한다.
