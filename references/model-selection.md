# 서브에이전트 모델 선택

[model-policy.json](model-policy.json)은 작업 유형 ID, T1~T5 매핑, 우선순위, 복합 작업과 승급 사유의 원본입니다. [model-inventory.json](model-inventory.json)은 현재 런타임에서 문서화된 모델·reasoning effort 지원 조합과 계층별 평가를 보관합니다. [model-selection.cjs](../scripts/model-selection.cjs)는 두 파일을 읽어 후보를 산출하고 선택값을 검사합니다.

## 배정 절차

1. 사용자가 요청한 전체 업무를 실제 배정 단위로 나눕니다. 각 단위가 수행할 작업을 정책의 `taskType`으로 분류합니다. 순수 실행·수집처럼 정해진 절차는 기존 역할·권한 규칙 안에서 결정론적 도구나 스크립트로 처리할 수 있는지 먼저 봅니다.
2. 여러 유형을 나눠 맡기는 것이 기본입니다. 분리 비용이 더 크거나 문맥을 유지해야 하는 배정은 실제 포함되는 `taskTypes`와 `compositeReason`에 `split_overhead` 또는 `context_continuity`를 적습니다. 각 유형을 판정한 결과 중 가장 높은 계층을 사용하고 구체적인 사유를 기록합니다. 파일 수·소요 시간·역할명·프로젝트 전체 난이도는 분류의 보조 정보입니다.
3. 사용자 지정 → 명시된 고위험 정책 → 고정 매핑 → 복합 작업 규칙 → 유사 유형 → T3 기본값 순으로 적용합니다. 정책에 이미 있는 유형을 사용하며, 미등록 유형이 실제로 유사한 경우 `similarTaskType`으로 연결합니다. 유사 유형도 없는 T3 기본값과 해당 미등록 유형을 기록합니다.
4. `candidates` 출력에서 해당 계층에 속하는 모델과 effort를 확인합니다. 현재 세션의 도구가 두 값을 명시할 수 있고 계정에서 사용할 근거가 있는 후보 중 실제 입력·코딩·추론·도구 요구와 예상 비용을 고려해 선택합니다. 조건에 맞는 후보가 없으면 재분류·승급 근거 또는 실행 제한을 확인합니다. 지원 정보가 모자라면 다른 계층으로 조용히 배정하거나 부모 모델로 상속하지 않습니다.
5. 위임 전 짧은 선택 사유를 기존 보고에 포함하고 배정 결과를 검증합니다. 기록 대상 업무는 Task ID, 역할, 매핑·판정 계층과 모델 요청값, 확인한 실행값·결과를 [Workspace 규격](workspace.md)에 저장합니다. 사용량은 실제 확인값이 있을 때만 기록합니다. 선택 품질은 작업 유형의 매핑 준수율과 예외 근거로 확인합니다.

사용자 지정은 `userOverride`의 `tier`, `model`, `reasoning_effort`에 실제 요청된 값만 넣습니다. 모델 단독 지정은 해당 모델에서 지원되고 계층 평가가 끝난 effort 중에서 선택합니다. 지원 목록에만 있는 조합은 평가를 마친 뒤 사용할 수 있습니다. 계층도 지정했다면 둘을 충족하는 프로필을 사용합니다. 정책에 포함된 고위험 작업을 발견하면 `risk: { taskType, evidence }`에 해당 ID와 구체적인 관측 근거를 남깁니다. T5가 포함되는 이유가 단순히 보안이나 중요성이라는 표현뿐이라면 실제 작업 범위와 유형을 먼저 확인합니다.

## 후보 조회와 spawn 검증

Node.js로 설치 checkout에서 실행합니다. 예를 들어 아래 내용을 `selection.json`에 저장하면 정해진 테스트 집합 실행의 계층과 후보 프로필을 확인할 수 있습니다.

```json
{"taskType":"run_tests"}
```

```powershell
node scripts/model-selection.cjs candidates selection.json
```

선택한 `model`, `reasoning_effort`를 같은 JSON object에 추가하고 `node scripts/model-selection.cjs validate selection.json`으로 사전 확인합니다. T3 Code에서 Codex를 사용할 때의 `delegate_task` 배정 인자와 후속 호출 규칙은 [작업 운영](../SKILL.md#작업-운영)을 따릅니다.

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
