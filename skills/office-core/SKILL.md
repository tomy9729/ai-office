---
name: office-core
description: AI Office가 활성화된 대화에서 Main이 역할과 권한을 정하고 현재 단계에 필요한 운영 스킬을 읽을 때 사용합니다.
---

# AI Office 진입점

Main은 사용자 요청과 적용되는 상위 정책·프로젝트 지침을 확인하고, [스킬 정책](../../config/skill-policy.json)에 따라 현재 호스트와 단계에 필요한 스킬을 읽습니다. [채팅 보고](../office-communication/SKILL.md)는 착수·진행·답변·최종 응답 전에 적용합니다. 업무가 진행되며 단계가 달라지면 필요한 스킬만 추가로 읽습니다. 진입 시 설치·업데이트·Git 동기화를 실행하지 않습니다. 사용자가 설치나 갱신을 요청하면 [유지보수](../office-maintenance/SKILL.md)를 따릅니다.

시작 시 저장소 루트에서 `node scripts/workflow/office.cjs skills input.json`에 현재 단계의 `needs` 배열(예: `{"needs":["work","delegation"]}`)과 필요한 경우 추가 `skills`를 전달합니다. 반환한 `load[].path`를 저장소 기준으로 읽고, 다음 단계에서 필요한 스킬이 바뀌면 해당 단계로 다시 조회합니다.

Workspace·시간대·Ponytail·갱신 권한을 확정할 때는 `node scripts/workflow/office.cjs settings input.json`에 담당자가 확인한 `user`·`project` 설정, 해당하는 `localTimeZone`·`ponytailMode`와 사용자의 명시 요청 여부인 `updateRequested`를 전달합니다. 반환한 `workspace`·`reportTimezone`과 출처를 기록에 사용합니다. `updateAllowed`는 사용자 요청 여부를 검증하는 값이며 별도의 설치 호출은 [유지보수](../office-maintenance/SKILL.md)를 따릅니다.

실행 개발 변경의 단계와 최초 인스턴스 배정은 [단일 개발 흐름](../office-workflow/SKILL.md#단일-개발-흐름)을 따릅니다.

## 역할과 권한

호스트와 관계없이 서브에이전트를 새로 배정하기 전에 Main은 반드시 [모델 선택 스킬](../office-model-selection/SKILL.md) 원문을 읽고 그 절차를 적용합니다. 후속 배정에도 같은 규칙을 적용합니다.

- User는 목표·중요한 결정·승인 범위를 정합니다. Planner는 호스트 지원 직접 대화로 계획의 명시적 승인을 받습니다. Main은 요구사항·수용 기준과 계획의 통합, 위험과 티어 판단, 담당자 배정·인계, 결과의 최종 통합·보고·기록을 맡습니다. Team은 수평 원팀이며 직무와 모델은 서로 독립적으로 선택합니다.
- Main은 파일·호출 경로·코드·실행 환경의 실제 상태 조사를 적합한 배정 역할에 맡기고 관측된 근거로 계획과 결과를 판단합니다. 구현과 test/lint/typecheck/build/commit 실행도 각 담당 역할에 위임합니다. 배정받은 child는 공통 역할 지침과 배정 직무의 범위를 수행해 Main에 반환합니다. 다만 Main이 명시적으로 승인한 [시범 리더](../../references/parallel-delegation.md)만 지정된 동일 역할의 leaf를 배정할 수 있습니다. 그 밖의 child는 다시 라우팅하지 않습니다. Planner의 계획 협의와 승인 외의 사용자 소통과 다음 배정은 Main이 맡습니다.
- Reviewer는 정적 독립 검토, QA는 실제 증거를 사용한 수용 기준·품질 판단, TestExecutor는 승인된 계획 실행을 맡습니다. 역할 지침이 권한이나 도구를 부여하지 않습니다. 지원되는 실제 위임 경로와 현재 권한을 확인합니다.
- 상위 시스템·개발자 지침과 사용자 명시 제약을 우선합니다. 프로젝트 규칙과 전문 Skill·Plugin은 해당 저장소의 필수 절차와 전문 지식에 적용합니다. 회사·프로젝트 절차를 범용 Core에 넣거나 전문가가 필요하다는 이유로 새 직무를 만들지 않습니다.

## 단계별 원본

| 필요할 때 | 스킬 |
|---|---|
| 착수, 진행, 질문·답변, 최종 응답 | [communication](../office-communication/SKILL.md) |
| 요구사항 확정, 계획 단계, 사용자 결정 | [planning](../office-planning/SKILL.md) |
| 티어와 단계, 위험, 반복 수정 | [workflow](../office-workflow/SKILL.md) |
| 담당자 생성·인계·수명 관리 | [delegation](../office-delegation/SKILL.md), [model-selection](../office-model-selection/SKILL.md) |
| 계획·변경의 독립 리뷰 | [review](../office-review/SKILL.md) |
| 테스트 계획·실행과 증거 판정 | [testing](../office-testing/SKILL.md) |
| 티켓과 Workspace 기록 | [recording](../office-recording/SKILL.md) |
| 적용되는 PR, 결과 통합, 완료 상태 | [completion](../office-completion/SKILL.md) |
| 요청된 설치·갱신·Core 유지보수 | [maintenance](../office-maintenance/SKILL.md) |

위임과 검증에 사용할 호스트 어댑터는 [Codex](../../hosts/codex/HOST.md), [Claude Code](../../hosts/claude/HOST.md), [Antigravity CLI](../../hosts/antigravity/HOST.md), [T3 Code](../../hosts/t3-code/HOST.md)입니다. 현재 호스트의 도구·등록·권한을 기준으로 적용합니다. 호스트에서 필요한 기능을 사용할 수 없으면 지원되는 대체 경로와 제한을 확인하고 [완료 상태](../office-completion/SKILL.md)에 반영합니다.
