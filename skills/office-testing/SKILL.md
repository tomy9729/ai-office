---
name: office-testing
description: 프로젝트 필수 검사, 테스트 설계·실행, 브라우저 검증, 실패 분석과 QA 판단을 인계하거나 증거를 확인할 때 사용합니다.
---

# 테스트와 QA

[테스트 역할 운영](../../references/testing.md)이 역할별 책임·JSON 계획·case 출력·실행 경계의 상세 규격입니다. 현재 변경에는 [업무 티어](../office-workflow/SKILL.md)와 프로젝트·전문 스킬 검증 기준을 함께 적용합니다.

- Main은 수용 기준과 범위를 정하고 세부 계획은 TestPlanner, 코드·테스트 작성과 수정은 Implementer, 승인된 계획 실행과 증거는 TestExecutor에 맡깁니다. Reviewer는 현재 단계에 필요한 증거 존재와 대상 버전을 검토하고, Debugger는 실제 증거에서 실패 원인을 분석하며, QA는 증거로 최종 품질을 판단합니다. 역할 간 인계는 Main을 통합니다.
- 업무 T3 이상은 테스트를 설계하고 실행합니다. T1·T2에도 새 동작·계약 변화·회귀 경로·사용자 지정 검증이 있으면 계획에 포함합니다. 프로젝트·전문 Skill 필수 검사는 모든 티어에서 적용합니다. 기존 승인 계획이 해당 버전에 유효하면 재사용하고 단일 검사는 한 case로 인계할 수 있습니다.
- TestPlanner는 구현·리뷰와 병행할 수 있고, 실행 전에 `version`, `working_directory`, `order`, `cases`와 필요한 timeout/cleanup이 있는 계획을 승인받습니다. case에는 사전 조건·실행 명령 또는 동작·기대값·통과/실패 조건·증거를 적습니다. 브라우저에는 필요한 호스트 통합과 실제 URL을 정합니다. [TestPlanner 계약](../../references/testing.md#testplanner-계약)
- TestExecutor는 구현과 적용되는 선행 리뷰를 마친 버전에 승인된 순서로 계획을 실행합니다. 변경형 도구 실행은 Implementer에게 맡깁니다. 실제 UI/통합/환경 의존 검증을 계획했으면 해당 호스트 통합에서 실행하고, 권한·사전 조건·도구·부작용·쓰기 경계를 확인할 수 없으면 차단 사유를 반환합니다. Codex IAB, Claude in Chrome, Antigravity 브라우저 및 T3 Code의 실제 지원 여부는 해당 [호스트 어댑터](../office-core/SKILL.md#단계별-원본)를 따릅니다. [TestExecutor 출력과 실행 한계](../../references/testing.md#testexecutor-규칙과-플랫폼-한계)
- FAIL은 Debugger, NEEDS_REVIEW는 TestPlanner 또는 QA에 인계합니다. 모호한 요구의 사용자 확인은 Main이 맡습니다. 실제 버전·명령/동작·기대값·증거·미실행 이유를 보존합니다. QA는 정적·모의·실제 UI/API 증거를 구분하고 수용 기준 영향과 누락을 판단합니다. 새 증거 없이 같은 실패를 반복하지 않습니다.
- Core와 설치 검증은 저장소의 회귀 결과, 호스트별 새 세션의 발견·가드 허용/거부·실제 접수, 브라우저 지원과 모델 관측을 각각 근거로 남깁니다. mock 통과로 실제 설치·실행 모델·사용량을 확인했다고 판단할 수 없습니다. [모델 선택 검증](../../references/testing.md#모델-선택-검증)

테스트 또는 최종 리뷰로 구현이 바뀌면 변경 버전의 선행 리뷰·영향 테스트·최종 리뷰를 순서대로 갱신합니다. 작업 중 생성한 테스트 파일은 PR 전에 삭제하고 기존 테스트 파일은 보존합니다. 삭제가 증거를 무효화하면 관련 검증을 다시 수행합니다.
