# Claude Code

Install with `node scripts/install/setup.cjs init --host claude --profile <CLAUDE_CONFIG_DIR>`. The installer writes a managed CLAUDE.md entry, renders agents/office-*.md and merges SessionStart and PreToolUse into settings.json. A fresh Agent call uses the role in subagent_type with explicit model and effort. The first prompt line carries the AI Office task name. T3 threads use delegate_task.

Examples and runtime behavior are in [portable installation](../../references/portable-install.md).
