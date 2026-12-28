# How email checks work

**Ready** requires both a current domain route and a recent delivery recorded for the same address in this workspace. An acceptance response, a valid domain or a high score alone cannot establish readiness. A delivery receipt records a previous outcome. It cannot guarantee inbox placement or future delivery. Always check consent and suppression separately.

## Evidence and decisions

| Finding | Verdict | Next step |
| --- | --- | --- |
| Prior hard bounce, complaint, unsubscribe or workspace suppression | Invalid | Respect the block. The reason distinguishes a policy block from a mailbox failure. |
| Malformed address, nonexistent domain or explicit null MX | Invalid | Confirm the address at the source. |
| Common spelling mistake | Risky | Review the suggested address with the contact. Outbound OS keeps the original. |
| Known disposable domain or a subdomain of one | Disposable | Ask for a permanent address. |
| Suspicious name or domain pattern | Risky | Review manually. A name alone cannot identify a spam trap. |
| Temporary DNS failure, missing route or conflicting mail records | Unknown | Check again later. |
| Catch-all evidence supplied to the evaluator | Catch-all | The individual mailbox remains uncertain. |
| Temporary delivery issue or ambiguous refusal | Unknown | Review the delivery event and retry the check later. |
| Shared inbox such as sales or support | Role | Review who receives mail there, even after a successful delivery. |
| Mail route without recent delivery evidence | Unknown | The optional send policy applies only to this reason, `mailbox_unconfirmed`. |
| Recent confirmed delivery to a personal address with a current route | Ready | Apply normal campaign eligibility checks. |

The parser supports quoted local parts, internationalized domains and plus tags. It uses the workspace's existing trimmed, lowercased identity and checks a single address at a time. It excludes display names, address literals, single-label domains and control characters. Suggestions never rewrite a lead.

Mail servers are ranked by MX preference. A single zero-priority [null MX](https://www.rfc-editor.org/rfc/rfc7505.html#section-3) explicitly declines mail. If there are no MX records, an A or AAAA answer can provide an [implicit route](https://www.rfc-editor.org/rfc/rfc5321.html#section-5.1). The verifier records SPF and DMARC publication at the queried domain as informational hints. These checks do not validate the policies. A null indicator means the lookup was skipped or unavailable.

The first mail route can identify Google, Microsoft, Yahoo, Proofpoint, Mimecast or Barracuda. A hosted gateway may front many recipients. The provider label and free-provider flag never decide eligibility. The verifier sends no test email and performs no SMTP recipient probes or account lookups. It does not infer catch-all status or a provider refusal from the provider's name. Catch-all and raw SMTP codes are supported as evaluator inputs when known. The current history reader uses stored delivery events and suppressions. It does not perform independent catch-all discovery or registration-age checks. Missing SMTP details remain null.

## Understanding a score

Scores rank available evidence on a 0–100 scale. They are heuristic and have no measured probability interpretation. The stored breakdown lists the actual points awarded for each result.

- Invalid and disposable results score zero.
- Other addresses start with 20 points for syntax. Published mail exchanges add 30, or an address-record fallback adds 15.
- Recent confirmed delivery adds 50 for personal addresses and shared inboxes.
- A shared inbox or risky pattern costs 15. A catch-all costs 25. A temporary failure costs 10.

A successful recent delivery can set `mailboxVerified` on a role account while `canSend` stays false. Only a ready verdict sets `canSend` true. The workspace can separately permit the unconfirmed-mailbox reason when installation policy allows.

## List maintenance

The disposable-domain list comes from the installed [MailChecker package](https://github.com/FGRibreau/mailchecker). It is bundled locally. There is no list download during a check. To refresh, review the package release, update `mailchecker` and its lockfile with `npm update mailchecker`, run `node --test test/emailVerification.test.js`, and deploy through normal review. Recheck affected addresses to refresh their stored results. Exact typo suggestions take priority where the lists overlap, so an address like `buyer@gmial.com` stays on hold for manual correction. The role names, common domain typos, provider suffixes and suspicious name patterns are curated in `src/utils/emailVerification.js`. Review changes against synthetic fixtures.

## MCP usage

Write access and an eligible workspace role are required to create jobs. Use `verify_email` with one `email`, or `verify_emails` with exactly one of `lead_ids`, `emails` or `all_leads: true`. The existing `verify_email_addresses` name accepts the same bulk inputs. Addresses must already belong to workspace leads. Use `force: true` to re-evaluate a cached address. DNS answers still use the shared domain cache.

Each call returns a job. Pass its `id` to `email_verification_status` as `job_id` and optionally select a `page` starting at 1. Check the job status and individual results before acting. The status tool can also list recent batches without a job ID. Read-only access cannot start a job.
