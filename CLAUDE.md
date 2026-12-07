# agent-session-guard-LAB

Demo-tier local standalone. Per-call versus session-aware scripted-agent decisions, and an exhaustive finite-model policy check. Work in progress: core is not reviewed or accepted yet. The default `airlines` cast is PingAir Airlines from the byte-identical copied shared brand at `server/src/brand/` (`1f764b44`). Bank, health and retail packs are unchanged. `content/customer-story.fixture.json` and `customer.config.example.json` are metadata examples, not live configuration; pack selection remains UI/API-owned.

- Node 26; `npm ci`; `npm test` (server includes `server/src/brand/*.test.mjs`; web Vitest includes the same copied brand test in its `lab` project); `npm run doctor`.
- Air unavailable 2026-12-04: builds/tests run locally by owner instruction.
- Mock only during development. Never use live credentials, create Privilege objects, or send a PingID push. Real is tested only with a stub door.
- Session-aware decisions are lab-illustrated, UNVERIFIED for Privilege. The finite-model check is not Cedar, SMT or formal automated reasoning; the Greenlight statement is an AWS announcement, not measured here.
- One session per workspace header `X-Workspace-Id`. No LLM; the agent is a bounded keyword planner.
- Never edit vendored files; re-vendor from the canonical and regenerate the pin. Canonical shared source commit is in README.md.
- Loopback bind 7845 only; Host check, same-origin JSON writes, bounded inert inputs, netguard enabled in Mock. Only `.example`/`.invalid` domains.
- Shipped: public repo, shelf card, proxy route `https://local.ping-devops.com:8443/agent-session-guard/`, submodule pin, tag v0.1.0. Browser proofs use the proxy URL; direct loopback is the fallback. Keep the UI status row current.
