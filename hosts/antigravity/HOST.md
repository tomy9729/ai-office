# Antigravity CLI

Install with `node scripts/install/setup.cjs init --host antigravity --profile <config-directory>`. The existing CLI integration uses ~/.gemini/config for hooks.json and agents/. The SessionStart hook points Main to office-core. The installer also places a managed GEMINI.md entry in the supplied profile. invoke_subagent selects office-<role>-flash or office-<role>-pro. The model comes from the generated role frontmatter. T3 threads use delegate_task.

Examples and runtime behavior are in [portable installation](../../references/portable-install.md).
