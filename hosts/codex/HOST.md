# Codex

Install with `node scripts/install/setup.cjs init --host codex --profile <CODEX_HOME>`. The managed block in AGENTS.md points to the checkout's office-core skill. The installer renders roles into agents/office-*.toml and merges the spawn model guard into hooks.json. Review the hook under Settings > Hooks and start a new session to load updated roles. Use native spawn outside T3 Code and the T3 adapter inside a T3 thread.

## 기존 프로필 이전

사용자가 이전을 요청한 기존 Codex 프로필에 전환 명령을 사용합니다. 대상은 관리 매니페스트가 없고 이전 Office 역할 TOML과 spawn 모델 가드 훅이 있는 프로필입니다.

```text
node scripts/install/setup.cjs migrate --host codex --profile <existing-CODEX_HOME> --user-requested
```

설치기는 이전 역할과 훅을 확인한 뒤 백업을 남기고 갱신합니다. 기존 Office 역할과 훅을 확인할 수 없거나 관리 중인 프로필이면 충돌을 반환합니다. 이전 후 같은 프로필에 `doctor`를 실행하고 Settings > Hooks의 훅과 새 세션의 Office 역할을 확인합니다. 복구가 필요한 경우 [README의 롤백 명령](../../README.md#설치)을 사용합니다.
