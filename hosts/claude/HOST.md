# Claude Code

Install with `node scripts/install/setup.cjs init --host claude --profile <CLAUDE_CONFIG_DIR>`. The installer writes a managed CLAUDE.md entry, renders agents/office-*.md and merges SessionStart and PreToolUse into settings.json. A fresh Agent call uses the role in subagent_type with explicit model and effort. The first prompt line carries the AI Office task name. T3 threads use delegate_task.

## 병렬 위임

[공통 병렬 절차](../../references/parallel-delegation.md)의 조사·테스트 단계에서 Main은 리더에게 허용된 자식 위임과 범위를 프롬프트에 명시합니다. 기존 설치 역할을 사용하고 역할을 매번 재생성하지 않습니다. 네이티브 `Agent`의 `subagent_type`, `model`, `effort`에는 선택 결과의 `hostArguments`를 사용하고, 프롬프트 첫 줄에 `promptFirstLine` 값을 넣습니다.

부모는 호출과 연결해 실제 관측한 고유 자식 또는 배정 ID를 `receipt.agentId`로 기록합니다. 동기 호출은 반환 직후 기록하며 반환에 ID가 없으면 연결된 작업 목록에서 확인합니다. 확인할 수 없으면 접수 증거를 만들지 말고 그 배정을 차단합니다. receipt의 모델은 요청한 선택 값이며 실제 실행 모델의 버전은 별도 관측으로만 보고합니다.

Examples and runtime behavior are in [portable installation](../../references/portable-install.md).
