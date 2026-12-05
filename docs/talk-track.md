# Agent session guard — talk track

## Start with per-call behavior
Keep **Per call** selected and ask the profile-and-email prompt. Each call is allowed alone. This matches the per-call behavior Real measures; all chat calls are simulated.

## Add session facts
Choose **New session**, then **With session context**, and repeat. The allowed profile read sets `pii_read`; the external email is refused. Say clearly: **lab-illustrated, UNVERIFIED for Privilege**. Refused calls never add facts.

## Hold the aggregate
Try two ordinary $300 refunds. The second is held at $600. Approve resumes that single held refund and updates the total to $600.

## Check Draft
Open **Policy check**, leave **Draft** selected and choose **Check**. The checker covers 2,592 feasible requests, pruned from 6,480 declared tuples. It finds one conflict, one shadowed rule, one unreachable rule and one gap, plus a P1 counterexample. Read the honesty line aloud: this is not formal automated reasoning over possible histories.

## Replay and fix
Replay opens a new chat and runs the counterexample history. The final external email is allowed after the earlier PII read. Fixed has no defect findings; protected P1 guard overlaps are reported separately so deleting P1 can produce the required allowed counterexample.

## Real boundaries
Real is for the owner, on an existing door, with only two configured read-only tools. It compares the second call alone versus after the first. No new Privilege objects, no hold door, no PingID push. Documentation labels per-call behavior; this lab never says “Privilege cannot”.
