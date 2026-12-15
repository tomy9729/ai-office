# Team 조합 예시

업무 티어와 필수 단계는 [업무 티어별 절차](../skills/office-workflow/SKILL.md#최소-절차와-검증-선택)를 따른다. 아래 다섯 조합은 같은 유형의 변경도 영향과 위험에 따라 역할이 달라질 수 있음을 보여 준다. 각 배정의 모델·effort는 [실제 작업 유형](model-selection.md)으로 정한다.

| 업무 티어·사례 | 역할과 단계 |
|---|---|
| T1 · 고칠 대상과 표현이 확정된 오탈자 | Main의 Planner Gate → Implementer 수정 → 적용되는 필수 검사가 있으면 승인된 TestPlanner 계획으로 실행 → 완료 기준 확인 → PR |
| T2 · 독립 함수의 단순 반환값 수정 | Main의 Planner Gate → Implementer 수정 → 독립 Reviewer가 호출자와 diff 검토 → 회귀 확인이 필요하면 승인된 TestPlanner 계획으로 실행 → PR |
| T3 · 여러 모듈에 걸친 설정 저장 기능 | Planner가 저장·화면 의존성과 수용 기준 명세 → Implementer 구현 → 독립 Reviewer의 계약 검토와 필요한 수정·재검토 → TestPlanner 설계와 TestExecutor의 통합·회귀 검사 → PR |
| T4 · 여러 호출자가 사용하는 공통 API 변경 | Planner의 버전이 식별되는 계획 → 다른 Planner의 독립 계획 리뷰와 수정 지적 확인 → Implementer 구현 → 독립 리뷰와 필요한 수정·재검토 → 테스트 → 최종 독립 리뷰 → PR |
| T5 · 광범위한 권한 계약 전환 | Planner 계획 → 다른 Planner의 독립 계획 리뷰와 수정본 재검토 반복 → Implementer 구현 → 독립 Reviewer 두 명 이상이 같은 diff에서 계약·호환성과 권한 회귀를 교차 검토하고 필요한 수정·재검토 → 테스트 → 테스트 결과와 최종 diff 교차 리뷰 → PR |

모든 조합은 [Planner Gate](../skills/office-planning/SKILL.md#planner-gate)를 거친다. T1·T2에서도 실행 방법이 확정되지 않았다면 Planner에 짧은 계획을 맡긴다. T3 이상은 방법과 완료 기준이 명확해도 정식 계획을 거친다. 사용자 결정의 공백을 확인할 Questioner는 필요할 때 Planner와 병렬 배정한다. 중요한 미결정은 Main에 `NEED_INFO`로 반환하고 Main은 즉시 사용자에게 질문한 뒤 의존 단계만 보류한다.

영향 조사가 필요하면 Explorer, 원인이 불명확하면 Debugger, 제한된 전문 자문에는 Specialist를 추가한다. 테스트 코드를 변경하면 업무 티어별 개발 흐름을 적용한다. T1·T2의 고정 검사나 변경 없이 검사만 실행하는 요청은 적용 가능한 승인된 TestPlanner 계획을 재사용한다. 해당 계획이 없으면 TestPlanner가 필요한 검사만 계획에 담아 TestExecutor에 인계한다. QA는 필요한 경우 실제 증거로 최종 품질을 판단한다.

같은 Concept 여러 명은 서로 다른 가설을 독립 조사할 수 있다. 동일 파일을 읽는 일은 병렬 가능하지만, 겹치는 파일을 쓰는 일은 순차화한다. 실제 tool 동시성 한도는 세션마다 확인한다.

Explorer의 조사 범위·경로와 심볼·의존성과 데이터 흐름·사실과 추론·주의 및 미확인 사항은 Main이 필요한 부분만 기존 할당 메시지로 후속 역할에 전달한다. Implementer는 수정 대상의 현재 코드를 확인하고 부족한 부분만 추가 조사하며, Reviewer는 해당 근거를 참고하되 현재 코드와 diff를 독립 검토한다. 변경으로 무효화된 사실만 재확인한다.
