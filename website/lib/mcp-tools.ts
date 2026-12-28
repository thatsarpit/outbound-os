/** The tools the MCP server in mcp-outboundos/src/tools exposes, by group.
    Keep in step with that folder; the home page and /mcp both count these. */
export const mcpToolGroups = [
  { name: 'Leads', tools: ['list_leads', 'get_lead', 'create_lead', 'update_lead', 'delete_lead', 'import_leads', 'list_tags', 'lead_timeline', 'lead_assign', 'lead_set_status', 'lead_toggle_pause', 'bulk_lead_action'] },
  { name: 'Campaigns', tools: ['list_campaigns', 'get_campaign', 'create_campaign', 'update_campaign', 'delete_campaign', 'start_campaign', 'pause_campaign', 'schedule_campaign', 'cancel_campaign_schedule', 'campaign_preview_leads', 'campaign_ab_results', 'populate_campaign', 'campaign_leads'] },
  { name: 'Inbox and follow-ups', tools: ['list_inbox_threads', 'list_follow_up_tasks'] },
  { name: 'Messages', tools: ['list_messages', 'send_whatsapp', 'send_whatsapp_file', 'list_media_files', 'send_email'] },
  { name: 'Analytics', tools: ['stats_overview', 'analytics_funnel', 'analytics_campaign_roi', 'analytics_email_performance', 'whatsapp_costs'] },
  { name: 'System', tools: ['system_status', 'system_pause_resume', 'whatsapp_accounts', 'whatsapp_templates', 'list_users', 'email_accounts', 'verify_email', 'verify_emails', 'verify_email_addresses', 'email_verification_status'] },
] as const

export const mcpToolCount = mcpToolGroups.reduce((sum, group) => sum + group.tools.length, 0)
