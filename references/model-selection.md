# 서브에이전트 모델 선택

[model-policy.json](model-policy.json)은 작업 유형 ID, T1~T5 매핑, 우선순위, 복합 작업과 승급 사유의 원본입니다. [model-inventory.json](model-inventory.json)은 현재 런타임에서 문서화된 모델·reasoning effort 지원 조합과 계층별 평가를 보관합니다. [model-selection.cjs](../scripts/model-selection.cjs)는 두 파일을 읽어 후보를 산출하고 선택값을 검사합니다.

## 배정 절차

1. 사용자가 요청한 전체 업무를 실제 배정 단위로 나눕니다. 각 단위가 수행할 작업을 정책의 `taskType`으로 분류합니다. 순수 실행·수집처럼 정해진 절차는 기존 역할·권한 규칙 안에서 결정론적 도구나 스크립트로 처리할 수 있는지 먼저 봅니다.
2. 여러 유형을 나눠 맡기는 것이 기본입니다. 분리 비용이 더 크거나 문맥을 유지해야 하는 배정은 실제 포함되는 `taskTypes`와 `compositeReason`에 `split_overhead` 또는 `context_continuity`를 적습니다. 각 유형을 판정한 결과 중 가장 높은 계층을 사용하고 구체적인 사유를 기록합니다. 파일 수·소요 시간·역할명·프로젝트 전체 난이도는 분류의 보조 정보입니다.
3. 사용자 지정 → 명시된 고위험 정책 → 고정 매핑 → 복합 작업 규칙 → 유사 유형 → T3 기본값 순으로 적용합니다. 정책에 이미 있는 유형을 사용하며, 미등록 유형이 실제로 유사한 경우 `similarTaskType`으로 연결합니다. 유사 유형도 없는 T3 기본값과 해당 미등록 유형을 기록합니다.
4. `candidates` 출력에서 해당 계층의 모델과 프로필에 필요한 effort를 확인합니다. 현재 세션의 도구가 요청값을 전달할 수 있고 계정에서 사용할 근거가 있는 후보 중 실제 입력·코딩·추론·도구 요구와 예상 비용을 고려해 선택합니다. 조건에 맞는 후보가 없으면 재분류·승급 근거 또는 실행 제한을 확인합니다. 지원 정보가 모자라면 다른 계층으로 조용히 배정하거나 부모 모델로 상속하지 않습니다.
5. 위임 전 짧은 선택 사유를 기존 보고에 포함하고 배정 결과를 검증합니다. 기록 대상 업무는 Task ID, 역할, 매핑·판정 계층과 모델 요청값, 확인한 실행값·결과를 [Workspace 규격](workspace.md)에 저장합니다. 사용량은 실제 확인값이 있을 때만 기록합니다. 선택 품질은 작업 유형의 매핑 준수율과 예외 근거로 확인합니다.

사용자 지정은 `userOverride`의 `tier`, `model`, `reasoning_effort`에 실제 요청된 값만 넣습니다. 모델 단독 지정은 유효 작업 계층 이상에서 해당 모델이 지원하는 가장 낮은 계층을 선택하며, 그 계층에 매핑된 effort가 여러 개면 모두 후보가 될 수 있습니다. 명시적으로 `tier` 또는 `reasoning_effort`를 지정한 경우에는 작업 계층보다 낮은 조합도 요청할 수 있습니다. 지원 목록에만 있는 조합은 평가를 마친 뒤 사용할 수 있습니다. 계층도 지정했다면 둘을 충족하는 프로필을 사용합니다. 정책에 포함된 고위험 작업을 발견하면 `risk: { taskType, evidence }`에 해당 ID와 구체적인 관측 근거를 남깁니다. T5가 포함되는 이유가 단순히 보안이나 중요성이라는 표현뿐이라면 실제 작업 범위와 유형을 먼저 확인합니다.

## 후보 조회와 spawn 검증

Node.js로 설치 checkout에서 실행합니다. 예를 들어 아래 내용을 `selection.json`에 저장하면 정해진 테스트 집합 실행의 계층과 후보 프로필을 확인할 수 있습니다.

```json
{"taskType":"run_tests"}
```

```powershell
node scripts/model-selection.cjs candidates selection.json
```

후보가 없으면 `exclusions`의 `not_in_policy`(정책에 없음), `runtime_unsupported`(런타임 미지원), `tier_too_low`(모델 단독 지정의 기준 계층 미달), `provider_unavailable`(사용 가능한 제공자 없음)를 확인합니다. 정확한 계층을 요구하는 요청은 `tier_mismatch`도 확인합니다. 모델만 지정한 경우 승급 계층은 하한으로 적용되며 재시도는 이전 시도의 계층으로 고정됩니다. 제외 항목에는 해당되는 `model`, `tier`, `reasoning_effort`, `providerInstanceId`가 함께 표시됩니다. `alternatives`에는 유효 작업 계층 또는 명시·승급·재시도 계층에서 사용할 수 있는 정책 프로필의 모델·effort·계층이 표시됩니다. T3 Code 프로필에 effort가 없으면 진단에는 `null`로 표시됩니다. 요청한 effort가 지원되지 않고 계층이 고정되지 않았다면, 원래 요청한 모델도 기준 계층 이상에서 사용할 수 있는 가장 낮은 계층의 대안으로 제시될 수 있습니다.

선택한 `model`, `reasoning_effort`를 같은 JSON object에 추가하고 `node scripts/model-selection.cjs validate selection.json`으로 사전 확인합니다.

### T3 Code 배정

Windows에서 설치된 T3 Code 0.1.13 데스크톱과 기존 서버를 정상 종료한 뒤 AI Office 체크아웃에서 가드가 연결된 로컬 웹 서버를 시작합니다.

```powershell
.\scripts\start-t3-office.ps1
```

이 명령은 T3 Code (Beta)에 포함된 Electron을 Node 모드로 실행하고, 설치된 서버 패키지에 preload를 연결합니다. 터미널에 `AI Office delegation guard active in T3 server 0.1.13.`이 표시되는지 확인합니다. 서버는 `127.0.0.1`에서 기존 T3 홈(`$env:USERPROFILE\.t3`)을 사용합니다. 터미널을 열어 두고 종료할 때 `Ctrl+C`를 사용합니다. 브라우저 자동 열기를 생략하려면 `-NoBrowser`, 설치 경로가 다르면 `-AppPath`를 지정합니다. 같은 설치의 T3 프로세스가 실행 중이거나 서버 버전·시작 경로·가드 연결 지점이 달라지면 시작이 중단됩니다.

가드는 이 Windows 로컬 웹 서버의 `delegate_task`에 적용됩니다. 기본 바로가기로 연 데스크톱 서버에는 preload가 로드되지 않습니다. 원격 배정은 가드 서버에서 거절됩니다. 정책 변경을 반영하려면 후보 조회에 사용하는 체크아웃에서 서버를 다시 시작합니다.

코드 리뷰와 `role: "review"` 배정의 `request.avoidModels`에는 알고 있는 구현 모델 ID를 넣습니다. 사람이 작성했거나 구현 모델을 확인할 수 없으면 `[]`를 명시합니다. 배열에 있는 모델은 다른 후보 뒤로 정렬되며, 다른 후보가 없으면 사용할 수 있습니다. 같은 계층 안의 작업 유형·정책 순서는 이 정렬 뒤에 적용합니다.

T3 Code에서 Codex, Claude Code, Antigravity에 배정할 때는 호스트의 `delegate_task`를 사용합니다. Main은 `orchestrator_capabilities`의 전체 응답과 실제 작업의 분류 요청을 Node.js 선택기에 전달합니다. 정해진 테스트 집합 실행은 `run_tests`(T1)입니다. 표준 입력용 JSON의 `request`에는 요청 객체(예: `{"taskType":"run_tests"}`), `capabilities`에는 전체 응답을 넣습니다.

```sh
node scripts/t3-model-selection.cjs -
```

위 명령은 표준 입력에서 JSON 하나를 읽습니다. 셸별 입력 전달 방식 대신 파일 두 개를 직접 전달할 수 있습니다. `request.json`은 요청 객체, `capabilities.json`은 전체 capability 응답입니다.

```sh
node scripts/t3-model-selection.cjs request.json capabilities.json
```

기본 후보 조회는 모든 적격 제공자를 대상으로 합니다. Main은 작업 권한·데이터 범위·승인·과금 조건을 확인하고 정렬된 `candidates`의 1순위 모델에게 맡깁니다. 선택한 후보의 `target` 객체 전체를 `delegate_task`에 그대로 전달합니다. `task` 첫 줄에는 다음 형식의 JSON에 후보 조회에 사용한 `request`를 넣고, 다음 줄부터 [작업 운영](../SKILL.md#작업-운영)의 원본 역할 지침과 업무 조건을 전달합니다.

```text
AI Office delegation: {"request":{"taskType":"run_tests"}}
```

- 사용자가 제공자를 지정했거나 필요한 도구가 특정 제공자에서만 동작하면 `request.providerInstanceId`와 최상위 `providerRestriction`을 함께 넣습니다. `providerRestriction`에는 `kind`(`user_requested` 또는 `provider_required_tool`)와 `evidence`를 넣고, `provider_required_tool`이면 `tool`을 추가합니다.
- 같은 계층의 우선 후보를 건너뛰거나 쿼터 거절 뒤 재시도할 때는 최상위 `fallback`에 선택한 후보의 `tier`와 구체적인 `reason`을 넣고 이유를 보고합니다.
- 실제 사용자 모델·effort·계층은 `request.userOverride`에 지정값과 `evidence`를 넣습니다. `compositeReason`을 쓰면 `request.compositeEvidence`를, 복합 근거 없이 미등록 유형을 쓰면 `request.unregisteredTaskEvidence`를 넣습니다. 이전 계층이 이전 작업 유형의 고정 계층과 다르면 `request.promotion.previousTierEvidence`를 넣습니다.

서버는 새 위임마다 호출자의 현재 capability로 CLI와 같은 선택기를 실행합니다. 정책 요청 누락, 부적격 대상, 근거 없이 건너뛴 후보, 실제로 해석된 제공자·모델·추론 옵션의 불일치는 배정 전에 거절됩니다. 이미 접수한 동일 요청은 T3 자체의 재요청 처리 경로를 따릅니다. Main은 분류와 사용자 지정·도구 제약·쿼터 오류 등 예외 근거의 사실성을 확인합니다.

[T3 Code 모델 정책](../scripts/t3-model-policy.json)의 각 프로필은 제공자 종류, 모델 ID, 계층, 근거와 필요한 경우 추론 옵션을 선언합니다. 같은 계층에서 `taskTypes`에 실제 작업 유형이 있는 프로필이 우선하며, 그다음 정책 배열 순서를 따릅니다. 동일 프로필을 여러 인스턴스가 지원하면 상속된 제공자, capability 응답 순서로 정렬합니다. `request.providerInstanceId`를 지정하면 해당 인스턴스만 대상으로 삼고, `userOverride`의 명시값도 그대로 제약으로 적용합니다. 런타임에 정확한 모델과 필요한 옵션 값이 있는 조합만 사용합니다.

T1은 기존 역할·권한 규칙 안에서 명령이나 스크립트로 완료할 수 있는지 먼저 확인합니다. LLM이 필요한 T1과 제한된 T2는 경량 프로필을 사용합니다. T3는 일반 구현·분석·검증에 맞는 표준 모델을 사용하며, T4와 T5는 복합 구현·설계와 고난도 추론을 맡을 상위 프로필을 사용합니다. 같은 계층에서 LLM이 필요한 범위가 명확한 파일·심볼 조사는 Gemini, 일반 코드 리뷰와 기술 문서 작성은 Claude를 우선합니다. 일반 구현은 배열 순서에 따라 Codex가 우선입니다.

#### 계획·요구사항 작업 유형별 우선 모델

위임이 필요한 배정의 실제 작업 유형을 기준으로 아래 우선 모델을 적용합니다. 위임 여부는 [작업 운영](../SKILL.md#작업-운영)의 기준을 따릅니다. Main이 직접 실행 순서를 정리하는 경우에는 별도 배정 없이 진행할 수 있습니다.

| 계층 | 작업 유형 | T3 Code 우선 모델과 추론 수준 |
| --- | --- | --- |
| T2 | `simple_execution_plan` · 목표·범위·접근법이 정해진 작업의 실행 순서 정리 | GPT-6-luna medium |
| T3 | `implementation_plan` · 일반적인 구현 계획 작성 | Claude Sonnet 5.5 medium |
| T3 | `requirements_gap_review` · 범위가 제한된 요구사항의 누락·모호함과 확인 질문 정리 | Claude Sonnet 5.5 medium |
| T3 | `task_dependency_analysis` · 개발 작업 분할 및 의존성 파악 | GPT-6.2-sol medium |
| T4 | `complex_requirements_analysis` · 여러 이해관계나 제약을 함께 검토하는 요구사항 분석 | Claude Opus 5.5 high |
| T4 | `detailed_feature_design` · 신규 기능의 상세 설계 | Claude Opus 5.5 high |
| T5 | `wide_change_strategy` · 광범위한 변경의 기술 전략 수립 | Gemini 4 Neon high |

Planner와 Questioner를 포함해 같은 유형의 배정에는 같은 기준을 적용합니다. Questioner가 정해진 범위에서 질문안을 만들면 `requirements_gap_review`를 적용합니다. 여러 이해관계나 제약을 비교해 중요한 요구사항을 확인해야 하면 `complex_requirements_analysis`를, 복잡한 요구사항 간 충돌을 해결해야 하면 `complex_requirement_conflict_resolution`(T5)을 적용합니다.

Antigravity 프로필은 T3 Code의 실제 `orchestrator_capabilities` 응답에서 노출된 Hydrogen, Carbon, Neon의 `thought_level`을 사용합니다. 이 응답은 모델 ID와 옵션을 요청할 수 있다는 근거입니다. 실제 위임에서 실행된 모델과 옵션은 별도로 관측합니다. [Google Antigravity 모델 문서](https://antigravity.google/docs/models)

호출이 실행 전 제공자 쿼터 부족으로 명시적으로 거절됐고 부작용이 발생하기 전에 종료됐음을 확인한 경우, 처음 시도한 후보의 계층을 `request.retryTier`에 넣고 거절된 인스턴스를 `request.excludedProviderInstanceIds`에 추가한 뒤 같은 요청으로 후보를 다시 조회할 수 있습니다. 바뀐 capability 응답을 받거나 초기 선택이 모델만 지정한 경우에도 처음 시도한 계층을 유지합니다. 다른 제공자는 사용자 지정, 기존 승인·과금 조건과 데이터 범위에서 허용되는 경우에만 선택합니다. 부분 실행이나 실행 여부가 불명확한 배정은 재실행하지 않습니다. 조건을 충족하는 후보가 없으면 실행 제한을 보고합니다.

Capability 응답은 요청 가능한 조합의 근거입니다. 계정의 잔여 쿼터는 제공자 쪽 오류나 실제 사용량 정보로 별도 확인합니다. Report 대상이면 실제 요청한 제공자·모델·옵션과 독립적으로 관측한 실행 정보 및 결과를 구분해 기록합니다.

### Native Codex 배정

Native Codex의 새 생성 호출에는 `model`, `reasoning_effort`, `fork_turns: "none"`을 명시합니다. 일반 배정은 생성 도구의 `task_name`에 `<기존_이름>__ao_<작업_유형_ID>`를 사용합니다. 예를 들어 `test_executor_check_build__ao_run_tests`입니다. 미등록 유형도 소문자·숫자·밑줄을 사용하는 ID로 전달합니다. 작업 목적과 범위, 완료 조건, 선택 사유는 기존 배정 메시지와 해당 Report에 기록합니다.

복합 작업, 유사 유형, 사용자 지정, 고위험, 승급에는 같은 정책 JSON을 사용해 이름을 생성합니다. 예외의 `evidence`는 `review_note_1`처럼 Report의 근거를 참조하는 짧은 ID를 넣습니다. 작업 이름은 평문으로 노출되며 인코딩으로 숨겨지지 않으므로 실제 근거·업무 데이터는 배정 메시지와 Report에 기록합니다.

```powershell
node scripts/model-selection.cjs task-name selection.json reviewer_check_core
```

명령이 출력한 전체 문자열을 `task_name`에 전달합니다. 신뢰된 [PreToolUse 훅](https://learn.chatgpt.com/docs/hooks#pretooluse)은 `task_name`의 정책 입력과 실제 `model`·`reasoning_effort`·`fork_turns`만 검사합니다. [Codex V2는 배정 메시지를 암호화](https://github.com/openai/codex/pull/26210)하므로 배정 본문은 읽지 않습니다. Main은 작업 분류의 정확성, 사용자의 실제 지정, 예외·승급 근거의 사실성, 현재 계정에서의 사용 가능성, 호출 뒤 관측한 모델과 결과를 확인합니다.

후속 task는 현재 적용되는 모델 조합을 확인하고 새 작업을 같은 정책으로 재판정합니다. `followup_task`는 모델·effort 변경 인자를 제공하지 않습니다. 기존에 설정한 조합이 새 작업에 맞는지와 역할·범위·리뷰 독립성을 확인해 재사용합니다. 조합이나 독립성이 맞지 않거나 기존 설정을 확인할 수 없으면 필요한 맥락과 근거를 전달해 새로 생성합니다. `list_agents`의 이름은 실행 모델의 확인 근거가 아닙니다. 이 사전 확인과 기록은 Main의 운영 책임이며 spawn hook은 후속 배정을 검사하지 않습니다.

## 승급과 결과 확인

실질적인 오류, 해결되지 않은 검증 문제, 초기 범위를 넘어선 복잡성, 계층의 기능·컨텍스트 부족, 중대한 위험 또는 구조적 설계 문제가 드러나면 기존 유형부터 다시 확인합니다. 일반 승급은 한 단계씩 적용합니다. 두 단계 이상 건너뛰려면 관측 근거로 재분류한 작업 유형이 목표 계층에 매핑되어야 합니다.

`promotion`에는 `previousTaskType`, `previousTier`, 목표 `tier`, 정책에 정의된 `reason`, 실제 관측 `evidence`, 기존 결과의 재사용 여부인 `reusedResult`를 적습니다. 네트워크·도구·권한·명령 오류는 원인을 고치거나 같은 계층에서 다시 시도합니다. 절약·작업량·사용량 균형은 강등이나 승급의 이유로 사용하지 않습니다.

## 인벤토리 갱신

설치·업데이트, 런타임이나 지원 목록의 변경, 모델 추가·제거 또는 사용자 요청이 있을 때 검토합니다. 현재 세션에 노출된 spawn 도구 명세로 지원 ID와 effort를 확인해 `runtime`을 갱신합니다. 코딩·코드 이해, 추론, 복합 지시, 긴 맥락, 다중 파일, 도구 사용, 응답 속도와 실제 사용량 근거를 바탕으로 `assessment.profiles`와 근거를 조정합니다. 인접 계층은 서로 다른 effort로 같은 모델을 공유할 수 있고 한 계층은 여러 모델을 가질 수 있습니다. 모델 변경만으로 `model-policy.json`의 업무 매핑을 바꾸지 않습니다.

실제 하위 모델을 독립적으로 관측한 경우 `observedExecutions`에 증거를 남깁니다. 초기 평가와 도구 명세는 세션의 지원 목록과 상대 평가 근거로 사용합니다. 계정 권한, 실제 비용·토큰·정확도는 별도 관측이 필요합니다. 지원 목록 자동 조회 API가 제공되지 않는 환경은 검증한 인벤토리를 사용하며 매 task마다 전체 모델을 다시 비교하지 않습니다.

검증 방법과 재설치 뒤 확인 범위는 [테스트 가이드](testing.md#모델-선택-검증), hook 설정은 [설치와 업데이트 가이드](../README.md#spawn-hook-설치)를 따릅니다.
