# 테스트 역할 운영

현재 등록된 역할은 Planner, Questioner, Explorer, Debugger, Implementer, Reviewer, TestPlanner, TestExecutor, QA, Specialist다. Main이 요구사항 확정과 사용자 질문·답변 중계를 맡는다. Main은 수용 기준·범위를 전달할 수 있지만 세부 테스트 owner가 아니다. 테스트 설계와 실행의 모델은 다른 배정과 동일하게 실제 작업의 [모델 선택 정책](model-selection.md)을 적용한다.

## 입출력·handoff·책임

| 역할 | 입력·시작 | owner 산출물 | 종료·handoff | 도구·테스트 경계 |
|---|---|---|---|---|
| Main | 사용자 요구 | 요구·수용 기준·역할 배정·통합·최종 보고 | 모호 요구는 질문, 계획은 Planner, 선택적 공백 검토는 Questioner | 코드/명령 실행은 위임, 세부 계획 owner 아님 |
| Planner | Main의 계획 작성 또는 독립 계획 리뷰 위임 | 실행 명세 또는 검토 버전과 통과·지적 | 명세·질문·검토 결과를 Main에 반환 | 읽기 전용, 테스트 설계·실행은 테스트 담당자에 인계 |
| Questioner | Main의 선택적 요구사항 공백 검토 위임 | 질문안·결정 영향과 근거 | NEED_INFO 또는 확인 범위를 Main에 반환 | 사용자 접촉·편집·하위 배정·테스트 없음 |
| Explorer | 지정 조사 질문 | 코드·호출·영향 사실과 근거 | 지정 질문에 답하고 종료 | 광범위 테스트 설계/실행 없음 |
| Debugger | 실패 관측·증거 | 재현 protocol, 실패 결과 분석·근본 원인·수정 방향 | 수정은 Implementer, 정식 계획 실행은 TestExecutor | 원인 분석 owner; 실제 재현 실행은 TestExecutor |
| Implementer | Main의 구현 범위·제약 | 제품·테스트 코드 변경 | 변경·자체 확인 보고 | 코드 수정 owner; 테스트 계획·정식 실행 owner 아님 |
| Reviewer | 대상 diff·요구사항·해당 버전의 검증 근거 | 독립 리뷰·교차 리뷰 또는 테스트 후 최종 리뷰 결과 | 검토 버전·지적·제한 보고 | 테스트 실행은 TestExecutor, 증거 기반 전체 품질 판정은 QA에 인계 |
| TestPlanner | 요구·diff·수용 기준 | 테스트 계획 JSON과 우선순위·조건·기대값 | 요구 모호하면 Main에 반환; 완료 시 Executor | 실행·코드 수정 금지 |
| TestExecutor | 승인된 TestPlanner 계획·최소 맥락 | 계획대로 실행한 case별 actual/evidence/status | FAIL→Debugger, NEEDS_REVIEW→TestPlanner 또는 QA, 결과→Main | 증거 부족·판단 필요는 NEEDS_REVIEW; 분석·수정·품질 판정 금지 |
| QA | 계획·evidence·수용 기준 | 증거 해석과 최종 품질 판단 | 근거·제한을 Main에 반환 | 중복 계획·실행 금지 |
| Specialist | Main의 제한된 전문 질문 | 전문 분석·권고 | Main에 반환 | 구현·테스트 설계/실행 없음 |

[업무 티어별 절차](../skills/office-workflow/SKILL.md#최소-절차와-검증-선택)에 따라 T3 이상은 TestPlanner가 계획을 설계하고 TestExecutor가 실행한다. T1·T2는 새 동작, 계약 변경, 회귀 경로 또는 사용자 지정 검증을 확인할 필요가 있을 때 해당 테스트를 추가한다. 프로젝트 필수 검사는 모든 티어에서 수행한다. 고정 검사나 프로젝트 필수 검사만 필요한 T1·T2도 실행 전에 그 검사에 유효한 승인된 TestPlanner 계획을 확인한다. 해당 계획을 재사용할 수 없으면 TestPlanner가 필요한 검사를 승인받을 계획에 담는다. 단일 검사는 관련 명령이나 동작과 조건·기대 결과·증거를 한 case에 명시할 수 있다.

TestPlanner는 구현·리뷰와 병행하여 계획을 준비할 수 있다. 다음 테스트 단계의 검사는 선행 리뷰에서 실행 예정으로 기록한다. TestExecutor는 적용되는 선행 리뷰와 재검토를 마친 버전에서 승인된 계획을 실행하고, Main은 증거를 실제 변경 버전에 연결한다. 검증 범위에 포함된 UI 상호작용·통합·환경 의존 동작은 실제 동작을 실행하고, 실행이 차단되면 확인 가능한 제약과 남은 검사를 보고한다. T4·T5에서 이 증거는 테스트 후 최종 리뷰나 최종 교차 리뷰에 전달한다. 테스트·최종 리뷰에서 변경이 필요하면 Main이 수정과 해당 선행 리뷰를 배정하고 영향받은 테스트·최종 리뷰를 다시 수행한다. 재작업 상한과 같은 지적의 반복 중단은 티어별 절차를 따른다. QA는 증거 기반 품질 판단이 필요할 때 추가한다. Child 간 인계는 Main을 통해 진행한다.

## TestPlanner 계약

계획은 JSON object이며 `version`, `working_directory`, `order`, 필요하면 `timeout_seconds`, `cleanup`, `cases`를 포함한다. 각 case는 `id`, `title`, `priority`, `type`, `precondition`, `expected`, `pass_condition`, `fail_condition`, `evidence`, `notes`가 필수고 `command` 또는 `action`이 있어야 한다. `type`은 automated/manual/browser 중 하나이고, `category`는 normal/fail/exception/boundary/regression 중 하나다. 사전조건은 배열로 구체적으로 쓰며 실제로 존재하는 실행 절차만 적는다. 브라우저 case에는 아래 호스트에 맞는 `browser` 값과 실행할 URL을 포함한다.

```json
{
  "version": "1", "working_directory": ".", "order": ["TP-001", "TP-002"],
  "timeout_seconds": 10, "cleanup": "none",
  "cases": [{
    "id": "TP-001", "title": "Node 실행 기본 확인", "priority": "high",
    "type": "automated", "category": "normal",
    "precondition": ["Node.js 실행 가능"],
    "command": "node -e \"process.exit(0)\"", "expected": "exit code 0",
    "pass_condition": "exit code === 0", "fail_condition": "exit code !== 0",
    "evidence": "exit code", "notes": "파일을 수정하지 않음"
  }, {
    "id": "TP-002", "title": "앱 화면 수동 확인", "priority": "medium",
    "type": "browser", "category": "normal",
    "precondition": ["테스트 예시 제목을 제공하는 fixture 페이지가 http://127.0.0.1:4173 에서 실행 중"],
    "action": "Codex in-app browser에서 URL을 열어 화면 제목을 확인",
    "browser": "codex_in_app", "url": "http://127.0.0.1:4173",
    "expected": "화면 제목이 테스트 예시와 일치",
    "pass_condition": "실제 제목이 테스트 예시와 일치",
    "fail_condition": "실제 제목이 expected와 다름",
    "evidence": "화면 제목", "notes": "URL 또는 사전조건을 검증하지 못하면 실행하지 않음"
  }]
}
```

단지 command가 테스트처럼 보인다는 이유로 실행 안전성을 추정하지 않는다. shell/browser 부작용·파일 쓰기 경계 또는 정책 강제를 확인할 수 없으면 실행 전 BLOCKED다.

## TestExecutor 규칙과 플랫폼 한계

PASS는 `TP-001 PASS` 한 줄. FAIL은 Expected/Actual/Evidence, BLOCKED는 Reason, NEEDS_REVIEW는 Evidence만 간결히 기록한다. 진행 설명·성공 로그 전체·불필요 요약은 금지한다. case 상태는 업무/metadata 상태가 아니다. 사용자 지정 결과 형식은 공통 채팅 보고 양식에서 해당 테스트 결과 본문의 예외다.

Codex 앱 in-app browser(CUA IAB, `codex_in_app`)만 사용한다. Chrome/Edge/Firefox/external 또는 headless Chromium 실행, 이를 시작하는 Playwright/Puppeteer 명령, 시스템 브라우저 설정 변경은 금지한다. in-app browser로 수행할 수 없으면 반드시 `<id> BLOCKED: Codex in-app browser cannot execute this test.` 한 줄을 그대로 쓰고 번역·요약하거나 일반 Reason 형식으로 바꾸지 않는다.

Claude Code는 `claude_chrome`으로 Claude in Chrome 통합을, Antigravity CLI는 `antigravity_browser`로 Antigravity의 브라우저 통합을 사용한다. 계획에 지정된 통합 기능이나 기존 권한으로 실행할 수 없으면 `<id> BLOCKED`와 Reason을 반환한다. 계획 밖의 브라우저 또는 shell 자동화로 전환하거나 시스템 브라우저 설정을 변경하지 않는다. [Claude 브라우저](https://code.claude.com/docs/en/chrome) · [Antigravity 브라우저](https://antigravity.google/docs/subagents)

Codex의 custom-agent TOML은 name/description/developer_instructions와 model/model_reasoning_effort를 지원한다. `features.shell_tool`, `features.apps`, `features.plugins`, `features.memories`, `features.request_permissions_tool`을 false로 설정할 수 있지만 `sandbox_mode`, `approval_policy`, `mcp_servers`, 임의 `allowedBrowsers`/tool deny allowlist로 역할 권한을 격리할 수 있다고 주장하지 않는다. 기본 agent fallback은 `fork_turns=none`, 최소 맥락과 원본 역할 지침을 포함한다. 새 agent_type 발견은 다음 세션에 확인한다. 모든 호스트에서 역할 지침만으로 OS 권한이 바뀌지는 않는다. 실행 제한을 강제할 수 없으면 시작하지 않는다. 실행 중 증거가 부족하거나 계획 밖 판단이 필요하면 NEEDS_REVIEW를 반환한다.

## 모델 선택 검증

```powershell
node --test scripts/test_model_selection.cjs scripts/test_spawn_model_guard.cjs scripts/test_t3_model_selection.cjs scripts/test_t3_delegation_guard.cjs scripts/test_t3_office_preload.cjs
```

정책 테스트는 등록 작업과 기준 계층, 여러 유형의 배정, 예외와 근거 있는 승급, 미등록 작업, 인벤토리 변경, 적격 후보가 없는 경우와 제외 사유·대안, 모델 단독 지정의 작업 계층 하한, `avoidModels`의 후순위 정렬과 대체 후보 사용을 검사한다. hook 테스트는 Codex 이벤트 형태를 stdin으로 전달하여 올바른 모델·effort가 통과하고 잘못된 조합, 상속으로 이어지는 누락과 잘못된 작업 유형 입력가 `deny`로 돌아오는지 검사한다.

설치 뒤에는 다음 Codex 세션에서 Skill과 역할의 노출, **Settings > Hooks** 또는 `/hooks`의 신뢰 상태와 설치 checkout 경로를 확인한다. 실제 새 배정으로 고정 계층에 속하는 모델·effort와 올바른 작업 유형 입력가 허용되는지 확인한다. 다른 계층의 조합을 같은 작업 유형에 전달한 호출은 hook에서 생성 전에 거부되어야 한다. 허용은 실제 실행 모델·effort 또는 토큰 사용량을 관측했다는 증거가 아니다. 실제 확인 가능한 값과 후속 배정 재검증 결과를 별도로 기록한다. 실행할 수 없었던 실제 동작은 미검증으로 표시한다.

T3 테스트는 정책 선택과 서버 가드, 모의 서버 모듈의 preload 연결을 검사한다. v2에서는 전체 업무 난이도와 개별 고정 계층, 호스트 capability와 운영자 설정에 따른 제공자 도출, 요청에 적힌 임의의 후보 축소 거부, 신호와 독립 리뷰 조건에 따른 순위, 첫 후보 검증 및 재시도 경계를 확인한다.

[가드가 연결된 T3 서버](model-selection.md#t3-code-배정)를 시작한 뒤 활성 메시지, 라우팅 v2가 없는 배정 거절, 요청의 후보 목록이 자동 도출 집합과 다를 때의 거절, 자동 도출 집합으로 고른 v2 1순위 대상의 배정 허용을 확인한다. 실제 모델·옵션과 사용량은 해당 실행의 독립된 증거가 있을 때 기록한다. 모의 경로의 재시도·오류 처리와 실제 서버에서 관측한 결과를 구분하며 관측하지 못한 실제 동작은 미검증으로 표시한다.

## Owner 매트릭스

| 작업 | Main | Planner | Questioner | Explorer | Debugger | Implementer | Reviewer | TestPlanner | TestExecutor | QA | Specialist |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 요구 정의·질문 | Owner | 위임 명세 | 공백 검토·질문안 | - | - | - | - | - | - | - | - |
| 코드 조사 | 조율 | 근거 사용 | - | Owner | 실패 근거 | 구현 범위 | diff 범위 | 변경 이해 | 계획 내 최소 확인 | evidence 이해 | 지정 조사 |
| 제품/테스트 코드 수정 | 범위 | - | - | - | 수정방향 | Owner | - | - | 금지 | - | - |
| 정적 리뷰 | 통합 | - | - | - | - | - | Owner | - | - | 누락 참고 | - |
| 테스트 설계 | 범위·수용 기준 | 명세 | - | - | 진단 protocol | 테스트 코드만 | 계획 일치 여부 | Owner | 금지 | 결과 기준 이해 | - |
| 계획 실행·증거 | 위임 | - | - | - | 원인분석에 필요한 실행을 TestExecutor에 요청 | 자체 확인 범위만 | 누락 확인 | 금지 | Owner | evidence 참고 | - |
| 실패 원인 | 통합 | - | - | 사실 조사 | Owner | 배정 수정 | 회귀 영향 | 계획 명확성 | 증거만 | 결과 해석 | 전문 근거 |
| 최종 품질 판단 | 최종 통합 | - | - | - | - | - | 정적 검토 | - | 금지 | Owner | - |
