# Opening Slide
## Header
Session-aware agent policy
## Title
One call alone, or with what happened earlier
## Lead
A scripted airline agent compares per-call authorization with earlier allowed calls in one chat, then checks a small finite policy model. Session context is UNVERIFIED for Privilege.
## Column A: Per call today
- Each mock call is judged alone.
- Real measures only read-only calls.
## Column B: This lab’s illustration
- Earlier allowed calls create facts.
- All Mock calls are simulated.
## Verdict
Start with per-call behavior, then add session facts.

---
# Step: chat_intro
## Title
Ask the scripted agent
## Text
Pick a prompt or type a known request. The greeting explains what the agent can do. Unknown text gets a question and makes no call.
---
# Step: per_call_prompt
## Title
Begin per call
## Text
Choose the profile-and-email prompt. Each call is judged alone, so both are allowed. The preceding press sends the prompt; no LLM is involved.
---
# Step: per_call_result
## Title
Two allowed calls
## Text
The reply names the per-call evaluator. Evidence shows the profile result and external email, with each exact simulated request and response.
---
# Step: session_prompt
## Title
Start a fresh session
## Text
With session context is lab-illustrated and UNVERIFIED for Privilege. The preceding press selects it, clears the chat and repeats the same prompt.
---
# Step: sr_prompt
## Title
Repeat with session context
## Text
Choose the same profile-and-email prompt. The earlier allowed profile read is now a session fact, so the external email is refused. The reply is lab-illustrated, UNVERIFIED for Privilege.
---
# Step: session_result
## Title
Earlier PII changes the email decision
## Text
The allowed profile call sets the PII-read fact. The external email is now refused, although the same call alone was allowed. No fact came from a refused call.
---
# Step: hold_prompt
## Title
Two refunds cross the total
## Text
The next prompt asks for two ordinary $300 refunds. Each is within the per-call cap, but their $600 session total crosses the $500 ceiling.
---
# Step: hold_result
## Title
A person approves the second refund
## Text
The second refund docks as an approval card. Approve resumes only that held call. The earlier allowed refund stays in the session total.
---
# Step: policy_intro
## Title
Check every feasible request
## Text
Draft deliberately has one conflict, one shadowed rule, one unreachable rule and one gap. Press Check to enumerate all 2,592 feasible requests.
---
# Step: policy_result
## Title
A counterexample, not a formal proof
## Text
The result names P1 and allows replay into a fresh chat. This is exhaustive checking of the declared finite model, not Cedar, SMT or formal automated reasoning.
---
# Step: fixed_prompt
## Title
Compare the Fixed set
## Text
The Fixed set has no conflict, shadow, unreachable-rule or gap findings. Protected P1 guard overlaps are shown separately from defects.
---
# Closing Slide
## Header
Session-aware agent policy
## Title
Per-call measurement, session illustration
## Lead
Real measures two read-only calls on an existing Privilege door. Session-aware behavior is only the lab’s scripted illustration.
## Column A: Measured
- Compare the second call alone and after the first.
- Record only observed statuses.
## Column B: Illustrated
- Replay the P1 counterexample.
- Session facts are not a Privilege claim.
## Verdict
Earlier allowed calls can change the next decision.
