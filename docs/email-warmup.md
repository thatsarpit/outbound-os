# Ramp up an email sender

Available only when an operator sets OUTBOUNDOS_REVENUE_TOOLS=true on a secondary workspace with its own OUTBOUNDOS_WORKSPACE_ID and database. The primary runtime and unnamed workspaces are excluded. The default is off. Review provider policies and obtain permission before sending.

Open **Integrations → Email → Email warmup** as an admin. Enable a sender, set a starting cap, a daily increase and a maximum, then choose the start and end hours and rest days. Select **Save warmup**. The times follow the displayed workspace timezone. Start is inclusive and end is exclusive.

For example, a Monday start at 5 with an increase of 5 and a ceiling of 25 allows at most 5 automated sends on Monday and 10 on Tuesday. A rest day blocks automated email and skips the increase. Each other calendar day advances the ramp, including days with no sends. Editing a running plan keeps the original start. Disabling and re-enabling starts over.

The lower of the ramp and account caps applies. Existing hourly and shared Brevo checks still run. Manual sends consume account capacity. Warmup limits automated campaign, sequence and queued email. It generates no traffic. Brevo marketing batch submissions are blocked while warmup is enabled.

Open **Email deliverability** to investigate a hold. Automation pauses above 2% hard bounces or at least 0.3% complaints for accepted mail in the past seven days. An unavailable report also blocks automation. Small samples are sensitive to a single event. Missing events can understate the risk. A hold clears when the checks pass again. Queued email waits at least 15 minutes before checking again. Review paused campaigns before resuming.
