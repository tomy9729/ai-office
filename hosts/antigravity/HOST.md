# Antigravity CLI

Install with `node scripts/install/setup.cjs init --host antigravity --profile <config-directory>`. The existing CLI integration uses ~/.gemini/config for hooks.json and agents/. The SessionStart hook points Main to office-core. The installer also places a managed GEMINI.md entry in the supplied profile. invoke_subagent selects office-<role>-flash or office-<role>-pro. The model comes from the generated role frontmatter. T3 threads use delegate_task.

## 병렬 위임

[공통 병렬 절차](../../references/parallel-delegation.md)의 조사·테스트 단계에서 Main은 리더에게 허용된 자식 위임과 범위를 프롬프트에 명시합니다. 기존 설치 역할을 사용하고 역할을 매번 재생성하지 않습니다. 네이티브 `invoke_subagent`의 `TypeName`에는 선택 결과의 `hostArguments.TypeName`을, 프롬프트 첫 줄에는 `promptFirstLine` 값을 사용합니다. 선택한 설치 역할의 `flash` 또는 `pro`가 모델 계층이며 내부 `t1`–`t5`는 호출의 effort가 아닙니다.

부모는 호출과 연결해 실제 관측한 고유 자식 또는 배정 ID를 `receipt.agentId`로 기록합니다. 동기 호출은 반환 직후 기록하며 반환에 ID가 없으면 연결된 서브에이전트 목록에서 확인합니다. 확인할 수 없으면 접수 증거를 만들지 말고 그 배정을 차단합니다. 개별 실행 모델 ID와 effort는 별도 관측 없이 추정하지 않습니다.

Examples and runtime behavior are in [portable installation](../../references/portable-install.md).
