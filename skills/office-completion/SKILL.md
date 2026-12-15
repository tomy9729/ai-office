---
name: office-completion
description: 결과를 통합하고 PR 적용 여부와 업무·기록·전체 완료 상태를 확인해 최종 보고할 때 Main이 사용합니다.
---

# 결과 통합과 완료 판정

최종 버전이 확정되면 `node scripts/workflow/office.cjs complete input.json`에 최신 `plan` 결과 또는 같은 입력 형식의 `request` 중 하나와 `evidence`·`recording`을 전달합니다. `evidence`의 키는 `gates[].id` 또는 기록 단계 ID이며 값은 관측 결과 배열입니다. 모든 행에 비어 있지 않은 고유 `eventId`를 부여하고 실제 `status`, `actor`, `proof`와 해당 단계가 요구하는 `version`·`check`를 담습니다. 통과 행의 `after`에는 적용되는 모든 직전 필수 단계에서 수락된 증거의 `eventId`를 넣습니다. 통과 행이 같은 단계·버전의 열린 `blocked` 또는 `fail`을 해소할 때는 해당 `eventId`를 `resolves`에 명시합니다. 필수 검사별 증거는 같은 `check`의 실패나 차단을 연결합니다. 선행 단계 또는 해소할 지적이 없으면 해당 배열을 생략할 수 있습니다. `skipped` 행은 열린 지적을 해소하지 않습니다. PR 결과에는 `url` 또는 `prId`와 `sourceBranch`·`targetBranch`를 함께 전달합니다. `recording`에는 적용되는 Workspace 경로(`workspace`)와 결정 기록 필요 여부(`decisionRequired`)를 포함합니다. `unfinished`와 `recordingPending`을 확인해 미완료·차단 단계부터 복구하고, 현재 증거의 `work_status`·`recording_status`·`status`를 보고에 사용합니다.

업무 T2 변경 버전 `v2`에서 리뷰 재검토로 지적을 해소하는 `evidence` 예시입니다. 다른 단계 증거는 해당 단계 ID로 같은 객체에 추가합니다.

```json
{
  "implementation": [
    {"eventId":"impl-v2","status":"pass","actor":"Implementer A","proof":"diff v2","version":"v2"}
  ],
  "review": [
    {"eventId":"review-v2-initial","status":"fail","actor":"Reviewer B","proof":"누락된 근거 확인 요청","version":"v2"},
    {"eventId":"review-v2-followup","status":"pass","actor":"Reviewer B","proof":"v2의 추가 증거 확인","version":"v2","after":["impl-v2"],"resolves":["review-v2-initial"]}
  ]
}
```

- [Planner Gate](../office-planning/SKILL.md)와 [업무 티어](../office-workflow/SKILL.md)가 요구하는 단계에서 실제 결과를 회수합니다. Main은 최종 변경 버전에 유효한 계획·리뷰·테스트, 프로젝트 필수 검사, 차단 지적 해소 여부를 함께 확인합니다. 적용되는 요구가 남으면 다음 단계와 담당자를 명시합니다.
- PR이 필요한 작업은 사용자 및 프로젝트가 허용한 경로에서 생성·갱신하고 실제 링크/ID·대상 브랜치·버전을 확인합니다. PR이 적용되지 않으면 그 근거를 쓰고, 필요한 PR의 권한·도구·저장소 경로가 부족하면 구체적 차단과 조치를 남깁니다. 지침만으로 외부 쓰기 권한이 생기지 않습니다. Core 원본 반영에는 [유지보수](../office-maintenance/SKILL.md)의 적용되는 Git 절차도 확인합니다.
- `work_status`는 업무 상태입니다. 필요한 계획·구현·리뷰·필수 검증·미해결 확인·Main 통합·최종 응답 준비·적용되는 PR과 Core Git 반영이 끝나면 `COMPLETED`입니다. 남은 일이 있으면 `PARTIAL`, 진행 차단이 있으면 `BLOCKED`입니다.
- `status`는 전체 상태입니다. 업무 완료, 최종 보고, 설정된 Workspace 기록과 INDEX·필요 결정·Dashboard까지 끝나야 `COMPLETED`입니다. Workspace 미설정이면 기록은 `해당 없음`입니다. 업무 완료 후 기록이 남으면 전체 `PARTIAL`과 ‘업무 완료 · 기록 미완료’, 기록이 차단되면 전체 `BLOCKED`와 ‘업무 완료 · 기록 차단’을 사용해 업무 상태를 보존합니다.
- [최종 보고](../office-communication/SKILL.md)와 [기록](../office-recording/SKILL.md)에서 업무 / 기록 / 전체 상태 / 남은 조치를 구분합니다. 기록 실패 단계·이유는 필요한 경우 `recording_issue`에 짧게 남기고 같은 티켓으로 재개합니다. 테스트 case 상태를 전체 업무 상태로 사용하지 않습니다.
