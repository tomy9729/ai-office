# T3 Code

Install with `node scripts/install/setup.cjs init --host t3-code --profile <T3-base-directory>`. The installer writes an AGENTS.md entry and `start-ai-office.ps1` in that directory. Start the local server with the generated PowerShell launcher. Pass `-AppPath` if the T3 executable is elsewhere. The launcher wires the checkout's server preload to the selected base directory. Installing files alone does not start a server or verify a provider account.

Configure the underlying provider's startup integration as well. In the current T3 thread Main reads [office-core](../../skills/office-core/SKILL.md) and uses delegate_task with the selected target. Read [model selection](../../references/model-selection.md) for the policy and capability lookup.
