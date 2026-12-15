---
name: office-model-selection
description: 새 배정이나 후속 작업의 정책 유형, 모델과 effort, 실행 후보, 승급·재시도를 정할 때 Main이 사용합니다.
---

# 작업 유형과 모델 선택

[공통 모델 정책](../../config/model-policy.json)은 작업 유형·계층·예외의 정본이며 [모델 인벤토리](../../config/model-inventory.json)는 공통 선택기에 사용하는 Codex 기본 지원 조합·평가·관측을 관리합니다. T3 Code는 [T3 라우팅 정책](../../config/t3-model-policy.json)에서 제공자별 프로필과 점수 기준을, Claude Code와 Antigravity CLI의 네이티브 위임은 [portable 모델 설정](../../config/portable-office-models.json)에서 각 지원 프로필을 읽습니다. [선택기와 호스트별 상세 계약](../../references/model-selection.md)에서 요청 필드·CLI·후보와 제외 근거·이전 요청 호환을 확인합니다.

배정 전 `node scripts/workflow/office.cjs select input.json`을 호출합니다. 입력의 `host`는 `codex`, `claude`, `antigravity`, `t3-code` 중 실제 배정 인터페이스이며 `request`에는 `taskType`과 적용되는 분류·요청·승급 근거를 담습니다. 네이티브 재시도는 실제 결과가 있는 `attempts`를 전달하고, 기본 후보보다 다른 적격 조합이 필요한 경우 `exception`에 정확한 모델·effort·사유·증거를 적습니다. T3 Code에는 전체 `capabilities`와 v2 `request.routing`을 전달하며 재시도 입력은 v2 요청에 포함합니다. `status: "SELECTED"`이면 `selected`의 모델·effort 또는 T3 `selected.target`을 호출에 사용합니다. `status: "BLOCKED"`이면 제외 근거를 확인하고 배정을 보류합니다. `deterministicToolPreferred`는 기존 역할 권한 안에서 절차가 고정된 작업의 실행 경로를 검토하는 신호입니다.

1. 역할과 별개로 실제 배정 단위의 유형을 분류합니다. 고정 테스트 집합 실행은 업무 전체 티어에 관계없이 `run_tests`(T1)입니다. 나눠 맡길 수 있는 유형은 분리하고, 문맥 유지나 분리 비용 때문에 묶으면 모든 유형과 이유를 적어 가장 높은 해당 계층을 적용합니다.
2. 사용자 지정 → 정책으로 명시된 고위험 작업 → 고정 매핑 → 복합 규칙 → 유사 유형 → 기본 T3 순으로 판단합니다. 사용자 지정에는 직접 요청된 필드만 담습니다. 단독 모델 지정은 기준 이상에서 지원하는 가장 낮은 계층, 명시 tier·effort는 그 요청에 맞는 지원 조합을 확인합니다. 높은 위험과 승급에는 정책에 정의된 유형·사유와 관측 근거를 남깁니다.
3. 현재 호스트·권한·capability·입력 요건에 맞는 최소 적격 조합을 조회하고 실제 실행 인자를 검증합니다. T3 Code v2는 전체 capability와 운영자 허용 범위로 순위를 계산해 정확한 1순위 `target`을 사용합니다. Reviewer의 구현 회사 제외 및 XL QA 후보 기준을 적용합니다. 점수·동점·제공자 가중치·시도 및 접수 확인은 [T3 계약](../../references/model-selection.md#t3-code-배정)을 따릅니다. 적격 후보가 없으면 제외 사유와 확인 가능한 대안을 전달합니다.
4. 새 호출과 후속 실행 전에 역할·유형·계층·모델·effort·선택 근거를 확인합니다. 후속 조합이나 독립성이 확인되지 않으면 기존 에이전트를 재사용할 수 있는지 [위임 규칙](../office-delegation/SKILL.md)에서 확인합니다. 모델 상속이나 무근거 계층 변경으로 적격성 판단을 대체하지 않습니다.
5. 품질·검증·기능·맥락의 실제 부족, 범위나 위험의 변경은 먼저 재분류합니다. 일반 승급은 한 단계씩 하며 두 단계 이상은 근거 있는 유형 재분류가 필요합니다. 권한·도구·네트워크·명령 오류는 원인을 확인해 같은 계층이나 지원 경로에서 해결합니다. 비용 제약은 적격 후보 선택에 반영하고 용량·절약만으로 계층을 바꾸지 않습니다.
6. 요청한 값, 모델 선택기 출력, 실제 접수와 독립 관측을 각각 근거와 함께 남깁니다. 관측되지 않은 실행 모델이나 사용량을 추정하지 않습니다. [Workspace 배정 기록](../../references/workspace.md#모델-배정-기록)을 따릅니다.

인벤토리 갱신 시 현재 세션의 지원 목록과 시험·실제 관측 범위를 확인합니다. 모델 목록 변경은 작업 유형 매핑의 변경 근거가 되지 않습니다. 회귀와 실제 적용 확인을 구분하는 [검증 규칙](../office-testing/SKILL.md)과 [유지보수](../office-maintenance/SKILL.md)를 따릅니다.
