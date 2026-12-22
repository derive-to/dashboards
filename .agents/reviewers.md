# Reviewers

For an initial review, prefer two independent reviewers from different model families.
Give each the same pinned target, full requested scope, rubric, and allowed evidence.
Use Gemini Neon when available, paired with Opus or Sol. If Neon is unavailable, use
Opus and Sol. Use at most one reviewer per model at a time. Honor a model or scope
the user explicitly selects.

| Reviewer | T3 provider | Model |
| --- | --- | --- |
| Claude Opus | `claudeAgent` | An available Opus model, such as `claude-opus-5-5` |
| GPT Sol | `codex` | `gpt-6.2-sol` |
| Gemini 4 Neon | `antigravity` | `gemini-4-neon` |

Check the available models with T3's `orchestrator_capabilities` when exposed. Use the
host's reviewer tool if it supports the model. Otherwise start a T3 run with the
available provider instance ID and model ID. Set `audit_project` to the T3 project path
and `audit_prompt` to the prompt file. For Neon:

```sh
t3 thread start --provider antigravity --model gemini-4-neon --title "Neon review" "$audit_project" - < "$audit_prompt"
```

Use absolute paths to the pinned checkout, brief, evidence, and output in the prompt.
Give each reviewer its own scratch directory and report path. Those paths take precedence
over default paths in checklists. Reviewers score independently, without prior scores or
each other's findings. They use the skill as a checklist and return evidence and findings
without starting more reviewers, applying fixes, or publishing. Keep the repository's
access and command rules. Allow about 15 minutes per reviewer. Each covers every requested area
and every field of it (the full benchmark run's seven unless `--only`), and lists every real finding.

If a reviewer is unavailable or fails to cover the scope, try another available model.
If only one completes, continue and report the model, coverage, and reason for the gap.
The orchestrator verifies and deduplicates findings before assigning the final score and
recording the reviewers that completed the audit. Use the skill's existing fix and
confirmation limits.
