# Team 조합 예시

최소 절차·독립 리뷰·QA 선택은 [SKILL.md](../SKILL.md#최소-절차와-검증-선택)가 원본이다. Main은 배정 전에 [내부 배정 기준](../SKILL.md#최소-절차와-검증-선택)으로 필요한 역할을 판단한다. 개발 변경에는 Implementer, 독립 Reviewer, TestPlanner, TestExecutor를 각각 배정한다. 아래 예시는 작업에 따라 더 필요한 직무와 검증 범위를 보여 준다. 변경 없이 조사나 설명만 하는 작업은 필요한 직무를 선택한다. 각 배정의 모델은 [모델 선택 정책](model-selection.md)을 적용한다.

| 업무 | 후보 Concept | 기본 흐름 |
|---|---|---|
| Requirements | 계획이 필요하면 Planner 0~1, 사용자 결정 공백 검토 시 Questioner 0~1, 조사 필요 시 Explorer/Specialist 0~N | Planner Gate → 필요한 계획·공백 검토(병렬 가능) → 즉시 질문 중계 → 명세 → Main 배정 |
| Feature | 필수 역할, 필요한 Planner·Explorer·QA·Specialist | 흐름·영향 확인 → 구현 → 독립 리뷰와 필요한 수정·재검토 → 최종 버전의 검증 계획과 프로젝트 필수 검사 실행 |
| Bugfix | 필수 역할, 필요한 Debugger·Explorer·QA | 원인·영향 확인 → 수정 → 독립 리뷰와 필요한 수정·재검토 → 최종 버전 회귀 확인과 프로젝트 필수 검사 실행 |
| Refactor | 필수 역할, 필요한 Explorer·QA·Specialist | 참조·영향 확인 → 변경 → 독립 리뷰와 필요한 수정·재검토 → 최종 버전의 동작 보존 검사 실행 |
| 문구·문서·설정·Core 변경 | 필수 역할, 범위와 위험에 따른 추가 역할 | 변경 → 독립 리뷰와 필요한 수정·재검토 → 최종 버전의 기대 결과를 확인하는 실행 검사 |
| Investigation | Explorer 0~N, Debugger/Specialist 0~N | 질문별 독립 조사와 근거 수집 |
| Test | 테스트 코드를 변경하면 필수 역할, 기존 검사만 실행하면 TestExecutor와 필요한 TestPlanner·QA | 변경이 있으면 구현·독립 리뷰와 필요한 수정·재검토 → 승인된 계획 실행 → 필요 시 품질 판단 |
| QA | 필요한 TestPlanner/TestExecutor/QA만 선택, 실패 분석은 Debugger | 계획 검증 → evidence 기반 품질 판단 → FAIL은 Debugger |

모든 조합에 앞서 [Planner Gate](../SKILL.md#planner-gate)를 확인한다. 방법과 완료 기준이 정해진 기계적 요청은 Main의 PLANNER_PASS로 진행한다. 접근·순서·검증을 정해야 하면 범위가 제한된 계획도 Planner(T2)에 맡기고, 복잡한 계획은 T3 이상으로 맡긴다. Questioner는 선택 역할이며 Planner와 독립적으로 병렬 배정할 수 있다. 두 역할은 중요한 미결정을 NEED_INFO로 Main에 반환하고, Main은 즉시 사용자에게 질문한 뒤 의존 단계만 보류한다.

- **단순 버그 수정**에서 독립 함수가 빈 입력의 기본값을 잘못 반환하고 수정 방법과 기대값이 확정되어 있으면 Main이 `PLANNER_PASS`로 통과시킨다. Implementer가 호출 경로와 기존 동작을 확인하고 수정한다. 독립 Reviewer가 diff를 검토하고 수정이 필요하면 수정본을 다시 검토한다. TestPlanner는 기존 검사에서 빈 입력의 기대값을 확인하는 케이스로 짧게 계획한다. TestExecutor는 리뷰가 끝난 최종 버전에서 해당 케이스와 프로젝트 필수 검사를 실행하고 Main이 결과를 확인해 보고한다.
- **여러 모듈에 걸친 기능 추가**에서 사용자 설정을 화면에서 변경해 저장하고 다시 표시해야 하면 Planner가 모듈 간 의존성과 완료 기준을 정리한다. Explorer는 서로 의존하지 않는 화면·저장 흐름을 병렬로 조사할 수 있다. Implementer의 변경 후 독립 Reviewer가 모듈 간 계약을 확인하고 필요한 수정본을 재검토한다. TestPlanner가 UI 상호작용과 저장 통합을 확인하는 계획을 설계하고 TestExecutor가 최종 버전에서 실행한다. Main은 프로젝트 필수 검사와 검증 결과를 확인하고, 위험에 따라 배정된 QA의 판단을 반영해 보고한다.

같은 Concept 여러 명은 서로 다른 가설을 독립 조사할 수 있다. 동일 파일을 읽는 일은 병렬 가능하지만, 겹치는 파일을 쓰는 일은 순차화한다. 실제 tool 동시성 한도는 세션마다 확인한다.

Explorer의 조사 범위·경로와 심볼·의존성과 데이터 흐름·사실과 추론·주의 및 미확인 사항은 Main이 필요한 부분만 기존 할당 메시지로 후속 역할에 전달한다. Implementer는 수정 대상의 현재 코드를 확인하고 부족한 부분만 추가 조사하며, Reviewer는 해당 근거를 참고하되 현재 코드와 diff를 독립 검토한다. 변경으로 무효화된 사실만 재확인한다.
