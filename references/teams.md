# Team 조합 예시

최소 절차·독립 리뷰·QA 선택은 [SKILL.md](../SKILL.md#최소-절차와-검증-선택)가 원본이다. Main은 배정 전에 [내부 배정 기준](../SKILL.md#최소-절차와-검증-선택)으로 필요한 역할을 판단한다. 아래는 고정 팀이 아닌 초기 후보 조합이다. 필요 역할만 선택하고 인원과 순서를 task에 맞게 정한다. 각 배정의 모델은 [모델 선택 정책](model-selection.md)을 적용한다. 팀 조합 없이 직무 하나만 사용해도 된다.

| 업무 | 후보 Concept | 기본 흐름 |
|---|---|---|
| Requirements | 계획이 필요하면 Planner 0~1, 사용자 결정 공백 검토 시 Questioner 0~1, 조사 필요 시 Explorer/Specialist 0~N | Planner Gate → 필요한 계획·공백 검토(병렬 가능) → 즉시 질문 중계 → 명세 → Main 배정 |
| Feature | 필요한 Planner/Explorer, Implementer 1~N, 위험에 따른 독립 Reviewer·TestPlanner·TestExecutor·QA, 필요 시 Specialist | 목표·완료 기준 → 흐름·영향 확인 → 구현 → 필요한 리뷰·검증과 프로젝트 필수 검사 → Main 최종 확인·보고 |
| Bugfix | 필요한 Debugger/Explorer, 변경이 있으면 Implementer, 위험에 따른 독립 Reviewer·TestPlanner·TestExecutor·QA | 목표·완료 기준 → 발생 조건·원인·영향 확인 → 수정 → 필요한 리뷰·회귀 확인과 프로젝트 필수 검사 → Main 최종 확인·보고 |
| Refactor | Explorer 0~N, Implementer 1~N, Reviewer/QA/Specialist 0~N | 참조·영향 확인 → 좁은 변경 → 동작 보존 확인 |
| Investigation | Explorer 0~N, Debugger/Specialist 0~N | 질문별 독립 조사와 근거 수집 |
| Test | Implementer 1~N, Reviewer 0~N, TestPlanner/TestExecutor/QA는 위험에 따라 선택 | 필요한 역할 사이에서 구현 → 정적 리뷰 → 계획 설계 → 계획 실행 → 품질 판단을 인계 |
| QA | 필요한 TestPlanner/TestExecutor/QA만 선택, 실패 분석은 Debugger | 계획 검증 → evidence 기반 품질 판단 → FAIL은 Debugger |

모든 조합에 앞서 [Planner Gate](../SKILL.md#planner-gate)를 확인한다. 방법과 완료 기준이 정해진 기계적 요청은 Main의 PLANNER_PASS로 진행한다. 접근·순서·검증을 정해야 하면 범위가 제한된 계획도 Planner(T2)에 맡기고, 복잡한 계획은 T3 이상으로 맡긴다. Questioner는 선택 역할이며 Planner와 독립적으로 병렬 배정할 수 있다. 두 역할은 중요한 미결정을 NEED_INFO로 Main에 반환하고, Main은 즉시 사용자에게 질문한 뒤 의존 단계만 보류한다.

- **단순 버그 수정**에서 독립 함수가 빈 입력의 기본값을 잘못 반환하고 수정 방법과 기대값이 확정되어 있으면 Main이 `PLANNER_PASS`로 통과시킨다. Implementer 한 명이 호출 경로와 기존 동작을 확인하고 수정한 뒤 기대값을 자체 확인한다. 프로젝트 필수 검사를 적용하고 Main이 결과를 확인해 보고한다.
- **여러 모듈에 걸친 기능 추가**에서 사용자 설정을 화면에서 변경해 저장하고 다시 표시해야 하면 Planner가 모듈 간 의존성과 완료 기준을 정리한다. Explorer는 서로 의존하지 않는 화면·저장 흐름을 병렬로 조사할 수 있다. Implementer의 변경 후 독립 Reviewer가 모듈 간 계약을 확인하고 TestPlanner와 TestExecutor가 UI 상호작용과 저장 통합을 각각 설계·실행한다. Main은 프로젝트 필수 검사와 검증 결과를 확인하고, 위험에 따라 배정된 QA의 판단을 반영해 보고한다.

같은 Concept 여러 명은 서로 다른 가설을 독립 조사할 수 있다. 동일 파일을 읽는 일은 병렬 가능하지만, 겹치는 파일을 쓰는 일은 순차화한다. 실제 tool 동시성 한도는 세션마다 확인한다.

Explorer의 조사 범위·경로와 심볼·의존성과 데이터 흐름·사실과 추론·주의 및 미확인 사항은 Main이 필요한 부분만 기존 할당 메시지로 후속 역할에 전달한다. Implementer는 수정 대상의 현재 코드를 확인하고 부족한 부분만 추가 조사하며, Reviewer는 해당 근거를 참고하되 현재 코드와 diff를 독립 검토한다. 변경으로 무효화된 사실만 재확인한다.
