# Lead research

Online managers and admins can open **Lead research** on a lead, including in the mobile lead panel. Enter the decision-maker and role, full website or social profile URLs, Google rating and review count, outreach angle, competitor, gap and notes. Save before leaving. Clear a field and save to remove it. If somebody saved first, copy your changes before reloading the current record.

These fields are internal. The product, contact permissions, scores and outgoing messages stay unchanged. Research is stored separately in the workspace database and deleted with its lead. It is excluded from ordinary lead responses and CSV exports. Demo changes last until reload.

## Preview older records

Run `node scripts/preview-lead-research.mjs /path/to/snapshot.db` against an offline SQLite backup. It scans product text for explicit labels such as `Website:`, `Decision maker:` and `Competitor gap:` separated by lines, pipes or semicolons. It lists candidate lead IDs, matched field names, repeated labels and whether other text remains. Keep identifiers private. No contact values are printed. It skips leads with research records.

This is a review list. It cannot determine whether a field is correct, interpret unlabelled prose or apply a migration. Review the original record before copying data into the editor. Leave product information intact.

## Rollback

Back up SQLite before applying the additive LeadResearch migration. Older builds can ignore the table. To remove it on a stopped instance, preserve a post-change backup first, then restore the matching pre-change database and app. Restoring an old database discards later edits.
