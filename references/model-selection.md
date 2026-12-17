# 서브에이전트 모델 선택

[model-policy.json](../config/model-policy.json)은 작업 유형 ID, T1~T5 매핑, 우선순위, 복합 작업과 승급 사유의 원본입니다. [model-inventory.json](../config/model-inventory.json)은 공통 선택기의 Codex 기본 모델·effort 지원 조합과 계층별 평가를 보관합니다. [model-selection.cjs](../scripts/model-selection.cjs)는 실제 호스트에 맞는 런타임 프로필을 공통 분류 정책에 적용합니다. Claude Code와 Antigravity CLI의 네이티브 프로필은 [portable-office-models.json](../config/portable-office-models.json)에 있습니다.

## 배정 절차

1. 개발 변경은 모든 호스트에서 먼저 [공통 개발 흐름](../skills/office-workflow/SKILL.md#단일-개발-흐름)을 적용합니다. 실제 위임 단위로 나누고 각 배정의 `taskType`을 정책에 따라 분류합니다. 순수 실행·수집처럼 정해진 절차는 기존 역할·권한 규칙 안에서 결정론적 도구나 스크립트로 처리할 수 있는지 먼저 봅니다.
2. 여러 유형을 나눠 맡기는 것이 기본입니다. 분리 비용이 더 크거나 문맥을 유지해야 하는 배정은 실제 포함되는 `taskTypes`와 `compositeReason`에 `split_overhead` 또는 `context_continuity`를 적습니다. 각 유형을 판정한 결과 중 가장 높은 계층을 사용하고 구체적인 사유를 기록합니다. 파일 수·소요 시간·역할명·프로젝트 전체 난이도는 분류의 보조 정보입니다.
3. 사용자 지정 → 명시된 고위험 정책 → 고정 매핑 → 복합 작업 규칙 → 유사 유형 → T3 기본값 순으로 적용합니다. 정책에 이미 있는 유형을 사용하며, 미등록 유형이 실제로 유사한 경우 `similarTaskType`으로 연결합니다. 유사 유형도 없는 T3 기본값과 해당 미등록 유형을 기록합니다.
4. `candidates` 출력에서 해당 계층의 모델과 프로필에 필요한 effort를 확인합니다. [T3 Code의 새 배정](#t3-code-배정)은 가드가 검증하는 라우팅 v2의 1순위 대상을 사용합니다. 네이티브 배정은 현재 세션에서 요청·실행이 가능한 후보 중 실제 입력·코딩·추론·도구 요구와 예상 비용을 고려해 선택합니다. 조건에 맞는 후보가 없으면 재분류·승급 근거 또는 실행 제한을 확인합니다. 지원 정보가 모자라면 다른 계층으로 조용히 배정하거나 부모 모델로 상속하지 않습니다.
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

#### 업무 난이도와 개별 배정

모든 호스트의 업무 난이도 XS/S/M/L/XL은 업무 T1/T2/T3/T4/T5에 대응합니다. T3 Code에는 이 XS–XL 값을 `routing.workSize`로 전달하고 결과에서 대응하는 `routing.workTier`를 확인합니다. routing.workTier는 호환용 규모 정보입니다. 단계 순서는 단일 개발 흐름을 따르며 LOW/MEDIUM/HIGH는 영향과 위험을 검토할 때 참고합니다. Plan과 Report의 공수용 Size는 S/M/L을 사용합니다. Report는 업무 크기 XS를 S, XL을 L로 기록합니다. [단일 개발 흐름](../skills/office-workflow/SKILL.md#단일-개발-흐름)

개별 배정의 계층은 실제 `taskType`과 기존 예외 정책으로 결정합니다. 규모가 큰 업무의 정해진 테스트 실행도 `run_tests`(배정 T1)이고, 규모가 작은 업무에서도 등록된 고위험 작업 유형이 확인되면 해당 유형의 계층을 적용합니다. 계획 작성·계획 리뷰·요구사항 공백 검토도 각 배정의 실제 범위로 유형을 고릅니다. 예를 들어 `simple_execution_plan`은 배정 T2, `implementation_plan`과 `requirements_gap_review`는 배정 T3, `complex_requirements_analysis`와 `detailed_feature_design`은 배정 T4, `wide_change_strategy`와 `complex_requirement_conflict_resolution`은 배정 T5입니다.

#### 후보 조회와 요청 헤더

Main은 `orchestrator_capabilities`의 전체 응답을 선택기에 전달합니다. 선택기와 서버 가드는 현재 런타임에서 실행할 수 있는 Codex·Claude·Antigravity 인스턴스를 모두 확인하고, 운영자의 제공자 제한을 적용해 `routing.allowedProviderInstanceIds`를 도출합니다. 선택기는 제외된 인스턴스와 사유도 반환합니다. 사용할 조합이 없으면 실행 제한을 보고합니다.

배정 요청에서는 `request.routing.allowedProviderInstanceIds`를 생략합니다. 기존 요청 형식의 호환을 위해 입력해도 되지만, 도출된 인스턴스 집합과 정확히 일치하는지 확인하는 데만 쓰입니다. 값의 순서는 무관하며, 일부 인스턴스만 나열한 요청은 거부합니다.

프로젝트의 데이터 전송·계정·승인·과금 정책에 따라 제공자 범위를 제한해야 하면 운영자가 T3 서버와 선택기 실행 환경 모두에 `AI_OFFICE_ALLOWED_PROVIDER_INSTANCE_IDS`를 설정합니다. 값은 쉼표로 구분한 중복 없는 인스턴스 ID이며, 미설정 시 실행 가능한 세 제공자 계열을 모두 고려합니다. 빈 값과 중복 등 목록 형식 오류는 거부합니다. 목록에 있어도 현재 capability에 없는 인스턴스는 후보에 포함되지 않습니다. 이 설정은 실행 환경에 적용되므로 서로 다른 제공자 범위가 필요한 프로젝트는 각각 해당 범위가 설정된 환경에서 실행합니다. Main은 배정 전에 작업 데이터가 그 환경의 제공자에 전송될 수 있는지 확인합니다.

표준 입력용 JSON의 `request`에는 후보 조회 요청을, `capabilities`에는 전체 응답을 넣습니다. `request`에는 `taskType`, `routing.policyVersion: 2`, `routing.assignmentId`, `routing.role`과 Main이 정한 `routing.workSize`를 넣습니다. Main은 논리 배정마다 최초 후보를 조회하기 전에 새 소문자 UUID v4를 한 번 생성합니다. 예를 들어 `node -p "require('node:crypto').randomUUID()"`로 생성합니다. 같은 배정의 재조회와 재시도에는 그 ID를 유지하고, 별도 배정에는 새 ID를 사용합니다. `routing.role`에는 `Implementer`, `Reviewer`, `TestExecutor`처럼 실제 AI Office 직무명을 사용합니다.

```sh
node scripts/t3-model-selection.cjs -
```

별도 파일로 전달할 때 `request.json`은 요청 객체, `capabilities.json`은 전체 capability 응답입니다.

```sh
node scripts/t3-model-selection.cjs request.json capabilities.json
```

`candidates`의 첫 후보에서 `target` 전체를 `delegate_task`에 그대로 전달합니다. `tier`, `driverKind`, `rationale`, `score`와 `scoreBreakdown`으로 선택 이유를 확인합니다. `task`의 첫 줄에는 `AI Office delegation: `에 이어 후보 조회에 쓴 `request`를 한 줄 JSON으로 넣습니다.

```text
AI Office delegation: {"request":{"taskType":"run_tests","routing":{"policyVersion":2,"role":"TestExecutor","assignmentId":"a87c0cc1-656e-4db3-93ce-f4fffe1f8600","workSize":"M"}}}
```

- 다음 줄부터 [작업 운영](../skills/office-delegation/SKILL.md#작업-운영)의 원본 역할 지침과 배정 범위·완료 조건을 보냅니다. 작업에 필요한 파일·revision·검증 근거는 최소 범위로 전달하며 자격 증명이나 접근이 제한된 자료는 헤더와 본문에서 제외합니다. 교차 제공자 재시도에는 새 인스턴스의 허용 범위에서 사용할 수 있는 근거만 다시 전달합니다.
- 사용자가 제공자를 지정했거나 필요한 도구가 특정 제공자에서만 동작하면 후보 조회의 `request.providerInstanceId`와 헤더의 최상위 `providerRestriction`을 함께 사용합니다. `providerRestriction`에는 `kind`(`user_requested` 또는 `provider_required_tool`)와 `evidence`를 넣고, `provider_required_tool`이면 `tool`을 추가합니다.
- 사용자 지정은 `request.userOverride`에 지정값과 `evidence`를 넣습니다. `compositeReason`을 쓰면 `request.compositeEvidence`를, 복합 근거 없이 미등록 유형을 쓰면 `request.unregisteredTaskEvidence`를 넣습니다. 이전 계층이 이전 작업 유형의 고정 계층과 다르면 `request.promotion.previousTierEvidence`를 넣습니다.
- Reviewer 배정과 코드 리뷰에는 업무 크기와 관계없이 `request.avoidModels`로 확인한 구현 모델 ID를, `request.routing.implementationProviderInstanceIds`로 확인한 구현 인스턴스 ID를 전달합니다. 사람이 작성했거나 각 값을 확인할 수 없으면 해당 목록에 `[]`를 넣습니다. XS부터 L까지는 인스턴스 목록이 생략된 기존 요청도 처리합니다. XL 리뷰와 QA 전용 XL 검증에는 구현 인스턴스 목록을 전달합니다.

서버 가드는 새 위임에 라우팅 v2와 소문자 UUID v4 형식의 `routing.assignmentId`를 요구합니다. 현재 capability와 서버 환경의 제공자 제한으로 같은 선택기를 실행해 첫 후보만 허용하고, T3가 해석한 제공자·모델·추론 옵션이 선택값과 일치하는지 확인합니다. 후보가 사라졌거나 가드가 거절하면 결과의 `routing.providerExclusions`, `exclusions` 및 오류를 확인합니다. 적격 후보가 없거나 실행 경계를 확정할 수 없으면 제한을 보고합니다. 이미 접수한 동일 요청은 T3 자체의 재요청 처리 경로를 따릅니다.

#### 적격 후보와 순위

[T3 Code 모델 정책](../config/t3-model-policy.json)은 제공자별 모델·계층·추론 옵션과 순위 기준의 정본입니다. 작업 유형과 기본 계층 분류는 [공통 모델 정책](../config/model-policy.json)을 사용합니다. 선택기는 필요한 계층, 사용자 지정, 허용 인스턴스 및 런타임의 실행 모드·정확한 모델·옵션을 충족하는 후보를 먼저 고릅니다. Reviewer 배정과 코드 리뷰 작업은 XS부터 XL까지 확인된 구현 회사의 모든 모델과 인스턴스를 제외합니다. 회사는 모델 정책 또는 현재 런타임의 모델·인스턴스 ID로 확인합니다. 같은 회사로 제한하는 지정값이나 재시도에도 `implementing_provider_family` 제외를 적용합니다. `routing.reviewCoverage`는 다른 회사의 후보가 있으면 `independent_family`, 구현 회사는 확인했으나 적격 후보가 없으면 `no_eligible_target`을 표시합니다. 구현 모델과 인스턴스 목록이 모두 비어 있으면 `implementation_family_unknown`을 표시하고 나머지 적격 조건으로 후보를 고릅니다. 전달된 ID가 하나 이상인데 어느 회사도 확인할 수 없으면 같은 상태를 표시하고 배정을 차단합니다. 일부 ID에서만 회사가 확인되면 확인된 회사를 제외합니다. 코드 리뷰가 아닌 QA 전용 XL 검증은 기존 방식대로 확인된 구현 모델·인스턴스를 제외하고 다른 회사를 우선합니다. 같은 회사 후보만 남으면 `same_family_only`를 표시합니다. 독립성에 제한이 있으면 배정 근거와 함께 기록합니다.


선택기와 서버 가드는 `routing.assignmentId`와 정책의 `providerWeights`로 제공자 계열의 순서를 동일하게 계산합니다. 세 계열이 같은 우선순위로 모두 적격인 최초 배정의 기대 비중은 Codex 35%, Claude 40%, Gemini(Antigravity) 25%입니다. 일부 계열만 적격이면 남은 계열 간의 상대 비중을 적용합니다. QA 전용 XL 검증은 다른 회사를 먼저 고려합니다. 각 계열 내에서 작업·역할 적합성, 컨텍스트, 도구 활용, 속도, 효율, 쿼터, 부하와 리뷰 독립성의 가중 점수가 높은 후보를 먼저 고릅니다. 한 계열에 인스턴스나 모델이 여러 개 있어도 해당 계열의 비중은 같습니다. 모델별 컨텍스트·도구·속도·효율 평가는 정책의 상대 평가이며 해당 호출의 실측값은 Report에 따로 기록합니다. 동점은 작업 유형·직무·정확한 대상 키로 결정합니다. `request.routing.providerSignals`에는 실제 관측한 `{providerInstanceId, remainingQuotaPercent?, loadPercent?, evidence}`를 인스턴스별로 한 번씩 넣습니다. 각 항목에 근거와 0–100 범위의 관측 비율을 하나 이상 담습니다. 미관측 쿼터·부하는 중립으로 계산하며 관측된 쿼터가 0인 인스턴스는 제외합니다. Antigravity에는 실제 capability에 표시된 모델 ID와 `thought_level` 옵션을 사용합니다.

#### 실패 확인과 재시도

1. 호출이 접수되면 `taskId`를 보관하고 `task_status` 또는 완료 알림으로 상태를 확인합니다. 시간 초과나 응답 유실로 접수 여부가 모호하면 기존 `taskId`, 호스트의 하위 작업 목록과 관련 worktree·산출물을 확인합니다. 기존 작업을 찾으면 상태를 확인해 결과를 회수하고, 부분 실행이 확인되면 변경을 먼저 검토합니다. 실행 여부나 부작용을 확인할 수 없는 동안에는 해당 배정을 보류하고 제한을 보고합니다.
2. Main이 실제 실행 결과나 오류에서 안전한 다음 시도의 근거를 확인하면 직전 시도의 `tier`, 정확한 `target`, `reason`, 짧은 `evidence`, `executionState`를 `request.routing.attempts`에 시간순으로 추가합니다. 최초 호출을 포함해 최대 세 번이며 승급은 시도 묶음당 한 번입니다. 기존 `routing.assignmentId`를 유지하고 승인된 범위와 최신 capability로 다시 계산한 1순위 `target`을 사용합니다.

   | 관측한 실패 | `reason` / `executionState` | 다음 처리 |
   | --- | --- | --- |
   | 쿼터 부족으로 실행 전 거절 | `quota` / `before_start` | 실패한 인스턴스와 모델 조합을 제외하고 같은 계층에서 조회 |
   | 제공자 사용 불가로 실행 전 거절 | `unavailable` / `before_start` | 실패한 인스턴스를 제외하고 같은 계층에서 조회 |
   | 모델 또는 옵션 미지원으로 실행 전 거절 | `runtime_unsupported` / `before_start` | 실패한 정확한 대상을 제외하고 같은 계층에서 조회 |
   | 완료 결과의 실질적 결함 | `insufficient_result` / `completed` | 기존 결과·부작용을 확인한 뒤 정확한 대상을 제외하고 같은 계층에서 조회. 확인된 품질 근거와 정책 승급 사유가 있으면 한 계층 승급 |
   | 권한 거절, 부분 실행, 실행 여부 불명 | `permission_denied` 또는 상태 미확인 | 기존 상태와 권한을 확인하고 중단·보고 |

3. 완료 후 결함으로 다시 할당할 때는 남은 범위, 확인한 결과·변경, 실패 근거와 새 완료 조건만 전달합니다. 쓰기·배포·외부 동작이 겹칠 수 있으면 기존 부작용을 확인하고 중복 실행이 없는 범위를 정합니다. 승급은 완료된 시도와 일치하는 `request.promotion`에 [정책 근거](#승급과-결과-확인)를 담습니다. 후보가 없거나 한도에 도달하면 관측한 이유와 남은 작업을 보고합니다.

#### 실행 확인과 비교

접수·가드 통과·capability·표시 제목은 요청 또는 설정의 증거입니다. 호스트가 해당 `taskId`에 대해 실제로 노출한 실행 정보나 해당 제공자의 실행·사용 기록에서 실행 모델과 옵션을 독립적으로 확인합니다. 확인할 수 없는 실제 모델·옵션과 사용량은 미확인 상태로 남깁니다. Report의 `model_assignments`에는 호출마다 요청 및 확인한 실행 모델, 정책 버전·난이도, 제공자 계열, 시도 사유와 결과를 남깁니다. 재시도는 `retry_of`로 직전 배정에 연결합니다. 실제로 시도 대상이 확인된 T3 `driverKind`는 `codex` → `codex`, `claudeAgent` → `claude`, `antigravity` → `gemini`로 기록합니다. 해당 호출과 연결할 수 있는 소요 시간, 단위별 사용량과 출처, 테스트·리뷰 결과가 있으면 같은 행을 보완합니다. 원문 프롬프트·코드·자격 증명은 집계용 필드에서 제외합니다. [배정 기록 규격](workspace.md#모델-배정-기록)

Dashboard에는 현재 적용되는 최초 배정 정책 비중과 기록에서 집계한 종료 비중이 표시됩니다. 실제 종료 분포는 작업별 적격성, 제공자 지정, 독립성, 가용성, 재시도와 표본 크기에 따라 달라집니다. 분포와 사용량을 비교할 때는 기간과 유사한 작업 유형·계층·역할을 맞추고, 표본 수·관측률·출처를 함께 표시합니다. 재시도별 호출 수와 최종 결과는 배정 연결을 기준으로 읽습니다. 사용량은 단위와 출처가 같은 관측값끼리 비교하며 제공자 크레딧이나 쿼터에 임의 환율을 적용하지 않습니다.

#### 이전 요청과의 호환

`routing`이 없는 기존 호출은 이전 해석 방식과 `fallback`, `request.retryTier`, `request.excludedProviderInstanceIds`를 지원합니다. 새 배정은 v2와 `routing.assignmentId`를 사용하며, 재시도에는 `routing.attempts`를 추가합니다. v2는 이전 재시도 필드나 임의 후보 건너뛰기를 거절합니다. 가드가 비활성화되거나 v2를 지원하지 않는 서버에서는 설치 checkout과 시작 상태를 확인합니다.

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

## 적응형 라우팅 운영

호스트 프로세스에 절대 경로인 `AI_OFFICE_ROUTING_CONFIG`와 `AI_OFFICE_ROUTING_STATE_DIRECTORY`를 설정합니다. 선택기·서버·훅이 동일한 설정과 상태 디렉터리를 읽어야 합니다. 모드는 설정 JSON의 `mode`에 지정하며 `AI_OFFICE_ROUTING_MODE`로 덮어쓸 수 있습니다.

- `shadow`가 기본값입니다. 기존 후보로 실행하며 적응형 추천을 비교용으로 계산합니다. 상태 저장소와 UUID v4 배정 ID가 있으면 결정도 저장합니다. 평가나 가드 기록을 쓰지 못하면 해당 관측은 사용 불가로 처리합니다.
- `adaptive`는 적격 후보의 적응형 순위를 실제 배정에 적용합니다. 상태 저장소와 UUID v4 배정 ID가 필요합니다. 선택 결과의 결정 ID를 T3의 `routing.decisionId` 또는 Native의 `routingDecision`에 넣고 Native는 결정 ID가 들어간 작업 이름을 생성합니다. 가드는 실제 역할과 대상 및 현재 적격성을 확인하며, 승인·기록·중복 실행 확인에 실패하면 호출을 중단합니다.
- `legacy`는 적응형 평가와 학습을 끄는 복구 모드입니다. 진행 중인 호출의 접수 여부와 부작용을 먼저 확인하고 설정을 변경한 뒤, 새 배정을 기존 방식으로 선택합니다. 이전 결정 ID는 새 모드에서 재사용하지 않습니다.

설정 JSON은 `allowedBrands`, `allowedProfiles`, `halfLifeDays`, `minSamples`, `exploration`, `learning`, `sensitivity`, `preferences`, `native`, `profiles`를 받습니다. T3는 현재 capability의 모델·옵션을 읽습니다. Native는 설치된 런타임 지원 목록 또는 `native.<host>`에 등록한 `schemaVersion: 1`, `source: "operator"` 또는 `"runtime-export"`, `profiles` 인벤토리를 사용합니다. 운영자가 실제 조합을 확인해 갱신해야 하며, Native 목록을 호출마다 계정에서 자동 조회하는 기능은 없습니다. Antigravity는 설치된 역할 변형의 모델만 사용합니다. 비용과 지연은 확인한 값만 입력합니다.

증거 검증 프로세스에는 Ed25519 공개 키 PEM의 절대 경로를 `AI_OFFICE_ROUTING_EVIDENCE_PUBLIC_KEY`로 제공하고 개인 키는 별도로 보관합니다. 운영자가 실제 접수를 확인하면 `decisionId`, 호스트 영수증 지문 `receipt`, `acceptedAt`을 서명해 `node scripts/workflow/office.cjs routing-receipt receipt.json`으로 가져옵니다. 서명은 `signature`를 제외한 JSON에 대한 `routing-evidence.cjs`의 정규화 SHA-256 해시를 ASCII로 변환해 Ed25519로 서명한 Base64 값입니다.

독립 검증 후 같은 방식으로 결과에 서명하고 `node scripts/workflow/office.cjs routing-outcome outcome.json`으로 가져옵니다. 결과에는 결정 ID, 출처, 영수증 지문, 증거 지문 목록, 결과·실행 상태, 관측 프로필 ID, 완료 시각, 확인 결과를 넣습니다. 품질 학습에는 접수가 확인된 완료 결과와 독립 확인이 필요합니다. 고위험 배정은 현재 확인 항목을 모두 통과한 비교 가능한 성공 표본이 필요하고 탐색을 하지 않습니다. 자동 접수·결과 수집이나 제공자별 사용량·비용 정규화는 제공하지 않습니다.
