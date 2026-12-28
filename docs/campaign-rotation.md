# Review an email sender rotation

A manager can divide a populated email campaign across 2 to 10 eligible email addresses. For a campaign using both channels, the WhatsApp sender stays fixed to the reviewed identity and template. The feature requires an isolated secondary workspace with `OUTBOUNDOS_WORKSPACE_ID` and `OUTBOUNDOS_REVENUE_TOOLS=true`. Apply the nullable Campaign.emailRotation migration before using this build.

1. Choose a draft with a prepared audience. Open **Campaign launch** and expand **Email sender rotation**.
2. Select senders in priority order. A sender must be verified, enabled, allowed for the campaign pool and eligible under the workspace email policy. Pauses, warmup and hourly, daily and shared provider limits still apply.
3. Choose **Preview split**. Each sender takes a turn until its available slots run out. Review the number of recipients assigned to each sender. A preview holds no capacity and sends no messages.
4. Choose **Save rotation**. This records the reviewed assignments and invalidates earlier launch approval. Check the audience, message and preflight results before approving an immediate or scheduled launch.

Choose **Discard changes** to leave the saved plan alone. To return to single-sender delivery, choose **Clear selection**, **Review removal** and **Remove rotation**. Check the original sender before approving launch.

## When a plan changes

Cancel an active schedule before changing the plan. If a schedule paused before the first attempt and every recipient is still pending, saving a revised plan returns the campaign to draft and clears the old schedule. Once attempts exist, the plan stays locked.

If the audience or sender changes, review the plan again. An approved recipient stays with the same sender. If a sender becomes ineligible, inspect the cause before resuming. A capacity check can also change between preview and dispatch. The app never silently substitutes a different sender. An audience reset clears the saved plan.
