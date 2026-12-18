---
name: office-workflow
description: 개발 변경의 난이도·필수 역할·검토 순서·위험과 재작업 한도를 정할 때 적용합니다.
---

# 업무 단계와 재진입

## 단일 개발 흐름

실행 모드의 모든 개발 변경은 규모나 티어와 관계없이 조사(Explorer) → 계획과 사용자 승인(Planner) → 구현(Implementer) → 리뷰(Reviewer) → 테스트 계획(TestPlanner) → 테스트(TestExecutor) → QA → Main 통합 순서로 수행합니다. 최초 위임 단계마다 서로 다른 새 Sub Agent를 배정하고 한 담당자가 두 역할을 겸하지 않습니다. 각 단계의 완료 증거를 회수한 뒤 다음 단계로 진행합니다. 호스트 배정 접수 확인은 완료 증거가 아닙니다. 필수 담당자를 배정할 수 없으면 해당 단계를 차단합니다.

규모는 선택적인 분류·기록 정보이며 단계를 생략하거나 게이트를 변경하지 않습니다. 개별 배정 티어와 모델은 작업 유형에 따라 선택합니다. 원인 분석이 필요하면 Debugger를 추가합니다. PR과 기록은 적용되는 경우에 수행합니다. Plan Mode는 읽기 전용이며 실행하지 않습니다.

변경이나 실패가 발생하면 Main이 가장 이른 영향 단계부터 재진입을 승인하고 영향받은 리뷰와 검증을 순서대로 갱신합니다. 기존 증거는 대상 버전과 전제가 유효할 때만 재사용합니다. 재진입 담당자 수명은 기존 재사용 정책을 따릅니다. 계획과 작업 버전, 재진입 원인과 결과를 기록합니다.

채팅과 저장 Workspace 보고서에는 같은 순서의 표를 사용합니다. 재진입과 아직 수행하지 않은 단계도 행으로 포함하고 결과와 근거에 실제 상태를 표시합니다.

| 순서 | 단계·담당 | 개별 배정 티어 | 모델 ID | 수행 내용 | 결과 | 확인 근거 |
|---|---|---|---|---|---|---|
| 1 | 조사 · Explorer | 확인값 | 확인값 또는 미확인 | 조사 범위 | 상태 | 증거 |


## 단계 내 병렬 처리

Main은 각 실행 단계에 진입할 때 독립적으로 수행 가능한 적격 작업이 병렬 처리로 이점을 얻는지 판단합니다. 선행 조건과 승인, 테스트 순서를 지키면서 [위임 정책의 작업 운영](../office-delegation/SKILL.md#작업-운영)에 따른 역할 규칙과 확인된 가용 슬롯 범위에서 같은 단계의 작업을 위임합니다. 조사·테스트 단계의 시범 병렬 처리는 [병렬 위임 절차](../../references/parallel-delegation.md)에 따라 실행과 작업을 등록한 뒤 `node scripts/workflow/office.cjs parallel input.json`으로 선택합니다. Main은 리더에게 허용된 자식 위임을 명시하고, 상위 지침이 금지하거나 도구가 없으면 직접 배정합니다. 의존성이나 작업 범위 중복이 있으면 순차적으로 수행합니다. 다음 단계로 진행하기 전에 Main이 현재 버전에 필요한 모든 작업의 완료 증거를 확인합니다.

## 상황별 복귀

| 발견 상황 | 복귀 지점 |
|---|---|
| 목표·승인 범위 변경 | Main 접수부터 |
| 현재 동작·영향 범위 전제 변경 | Explorer부터 |
| 새 사용자 결정 또는 요구사항 충돌 | Planner 직접 대화와 승인 |
| 설계·작업 순서·완료 기준 변경 | Planner부터 |
| 제품 결함과 수정 범위 확인 | Implementer → 변경 리뷰 → 영향받은 검증 → QA |
| 재현된 결함의 원인 미확인 | Debugger의 원인 분석 후 근거에 따라 복귀 지점 판정 |
| 검증 케이스 또는 기대값 오류 | TestPlanner부터 |
| 실행 환경 문제 또는 증거 누락 | 환경 조율 후 TestExecutor, 계획과 버전이 바뀌면 영향을 받은 단계부터 |

## 단계 검증과 재작업 한도

접수하거나 복귀 지점이 바뀌면 `node scripts/workflow/office.cjs plan input.json`에 모드, 개발 여부, 미결정, 적용되는 검사·PR, 계획·작업 버전 및 재작업 근거를 전달합니다. 개발 요청의 계획을 READY로 회수하고, 단계 실행에는 아래 진입 검사를 적용합니다.

병렬로 추적할 때는 `plan` 요청 최상위에 고유 `runId`와 실제로 사용할 활성 위임 단계만 담은 `taskStages`를 전달합니다. 예를 들어 조사와 테스트를 모두 추적하면 `taskStages: ["investigation", "test"]`입니다. `runId`가 있는 실행에서 시범 조사·테스트 단계가 `taskStages`에 빠지면 해당 단계는 하나의 배정과 완료 결과만 허용합니다. `runId`가 없는 기존 입력은 호스트를 추정하지 않고 기존 배정 규칙을 유지합니다. `plan`으로 현재 `planVersion`·`workVersion`을 등록하고 반환한 `runId`와 `runSchemaVersion`을 확인합니다. 실행 상태는 기본 `~/.ai-office/runs` 또는 절대 경로인 `AI_OFFICE_RUN_STATE_DIRECTORY`에 저장합니다. 재개 시 원래 필수 게이트·`taskStages`와 현재 버전을 유지한 요청으로 `plan`을 먼저 호출하고, 별도로 보관한 단계별 증거를 다시 전달합니다.

추적 단계는 선행 단계의 현재 버전 증거를 확인한 뒤 spawn 전에 `stage`에 `{id,request,action:"register",tasks:[{taskId}],evidence}`를 전달해 전체 필수 작업을 등록합니다. [병렬 선택](../../references/parallel-delegation.md)에 따라 배정한 각 작업은 실제 호스트 접수 후 `{id,request,action:"receipt",assignment:{taskId,attempt,role,tier,model,receipt:{stage,role,model,agentId,receiptId}},evidence}`를 전달합니다. `receiptId`는 비어 있지 않은 256자 이하의 실제 호스트 접수 식별자이며 같은 실행에서 다른 단계·버전·작업·시도에 재사용하지 않습니다. 별도 호출 ID가 없으면 새 spawn에서 관측한 고유 agent 경로 또는 ID를 사용합니다. 같은 actor를 재사용할 때는 서로 다른 실제 호스트 호출 ID가 필요하며 확인할 수 없으면 새 agent를 생성합니다. 동기 호출은 반환 직후 부모가 receipt를 기록합니다. 첫 작업의 receipt가 `READY`이면 대기 중인 다른 작업의 접수를 기다리지 않고 해당 작업을 진행할 수 있습니다. 전체 단계와 다음 단계는 등록된 모든 task의 최신 시도가 현재 버전에서 통과하고 미해결 지적이 없을 때 완료됩니다.

추적하지 않는 단계는 기존처럼 `node scripts/workflow/office.cjs stage input.json`에 `{id,request,evidence,assignments:[{role,tier,model,receipt:{stage,role,model,agentId}}]}`를 전달해 선행 단계와 배정을 검증합니다. 위임 단계의 evidence actor는 실제 호스트에서 확인한 agentId를 사용합니다. 같은 인스턴스가 서로 다른 역할을 맡을 수 없습니다. investigation, plan, approval은 planVersion, implementation, review, test_plan, test, qa는 workVersion에 연결합니다. 완료 판정은 이전 버전의 통과 행을 수락하지 않습니다. 버전 부여 전 기록한 차단은 해소 증거를 요구합니다.

계획 수정과 구현 수정은 각각 기본 두 회차까지이며 최초 작성 후 지적에 따른 변경부터 계산합니다. 상한에 도달한 뒤 차단 지적이 남거나 새 근거 없이 같은 차단이 반복되면 중단하고 근거와 남은 조치를 보고합니다.

`approval` gate는 별도 assignment 없이 User의 현재 planVersion에 대한 명시적 승인과 근거를 기록합니다. Main은 Planner 완료 행을 기록하고, 이어 approval 증거에 actor를 User로, version을 해당 planVersion으로, after에 Planner 완료 eventId를, proof에 사용자 승인 근거를 기록합니다. plan은 개발 실행을 차단한 상태로 경로를 반환합니다. stage에서 현재 버전의 승인 증거를 확인한 뒤 구현에 진입합니다. 실질적 계획 변경 시 새 버전의 승인을 받습니다.
