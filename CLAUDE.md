# agent-session-guard-LAB

Demo-tier local standalone. Per-call versus session-aware scripted-agent decisions, and an exhaustive finite-model policy check. Work in progress: core is not reviewed or accepted yet.

- Node 26; `npm ci`; `npm test` (`node --test --test-reporter=spec test/*.test.js`); `npm run doctor`.
- Air unavailable 2026-12-04: builds/tests run locally by owner instruction.
- Mock only during development. Never use live credentials, create Privilege objects, or send a PingID push. Real is tested only with a stub door.
- Session-aware decisions are lab-illustrated, UNVERIFIED for Privilege. The finite-model check is not Cedar, SMT or formal automated reasoning; the Greenlight statement is an AWS announcement, not measured here.
- One session per workspace header `X-Workspace-Id`. No LLM; the agent is a bounded keyword planner.
- Never edit vendored files; re-vendor from the canonical and regenerate the pin. Canonical shared source commit is in README.md.
- Loopback bind 7845 only; Host check, same-origin JSON writes, bounded inert inputs, netguard enabled in Mock. Only `.example`/`.invalid` domains.
- No new GitHub repo/push/PR for this lab, no shelf/proxy/submodule/release until owner approval. A separate diagram-studio draft PR is authorized.
- Browser proof uses direct `http://127.0.0.1:7845/`; the proxy route is explicitly parked. Add the UI status row at first browser run.
