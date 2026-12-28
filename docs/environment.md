# Environment reference

Start with the [annotated example](../.env.example). Leave optional overrides commented unless needed. Apply build settings in the corresponding frontend project. Keep server credentials out of browser bundles.

## Install and runtime

Use a persistent SQLite volume. Set the API port and logging level here. Only enable proxy trust behind your own proxy.

`DATABASE_URL`, `API_PORT`, `NODE_ENV`, `LOG_LEVEL`, `TRUST_PROXY`, `OUTBOUNDOS_VERSION`, `INSTANCE_NAME`

## Public addresses

Use the dashboard origin for CORS and the external HTTPS URL for callbacks. APP_PUBLIC_URL is a fallback for PUBLIC_URL.

`CORS_ORIGIN`, `PUBLIC_URL`, `APP_PUBLIC_URL`, `PUBLIC_SITE_URL`

## Local sign-in

Set initial admin identity and password on the server. DASHBOARD_PASSWORD is a legacy fallback. Keep the signing secret stable.

`AUTH_PROVIDER`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_FULL_NAME`, `ADMIN_PHONE`, `DASHBOARD_ADMIN_EMAIL`, `DASHBOARD_PASSWORD`, `JWT_SECRET`

## Hosted workspaces

Pin each runtime to its own organisation. Only the primary lists private origins. Only a child sets its own workspace ID. See [workspace setup](workspaces.md).

`CLERK_SECRET_KEY`, `CLERK_PUBLISHABLE_KEY`, `CLERK_ORGANIZATION_ID`, `OUTBOUNDOS_WORKSPACES`, `OUTBOUNDOS_WORKSPACE_ID`, `OUTBOUNDOS_PRIMARY_WORKSPACE_NAME`, `OUTBOUNDOS_PRIMARY_INBOUND_ALIASES`

## Access and chat

Configure restricted roles and chat widgets per installation. Keep viewer mappings and inbound cutoffs scoped to the intended team.

`OUTBOUNDOS_AGENT_INBOUND_SINCE`, `OUTBOUNDOS_AGENT_REPLY_CLAIMS`, `OUTBOUNDOS_BROWSER_CHAT`, `OUTBOUNDOS_CHAT_WIDGETS`, `OUTBOUNDOS_PARTNER_VIEWERS`

## Business identity

Public business profile, branding and links. Check these before enabling templates.

`BUSINESS_NAME`, `BUSINESS_TAGLINE`, `BUSINESS_CITY`, `BUSINESS_COUNTRY`, `BUSINESS_WEBSITE`, `BUSINESS_INDUSTRY`, `BUSINESS_USP`, `BUSINESS_CERTIFICATIONS`, `BUSINESS_CURRENCY`, `BUSINESS_CATALOGUE_URL`, `BUSINESS_WHATSAPP_NUMBER`, `BUSINESS_WHATSAPP_URL`, `DASHBOARD_BRAND_NAME`, `DASHBOARD_TAGLINE`

## Sender identity

Installation defaults for older persona and signature paths. Verify each workspace independently.

`AI_PERSONA_NAME`, `AI_PERSONA_TITLE`, `AI_PERSONA_GENDER`, `BUSINESS_SENDER_NAME`, `EMAIL_SIGNATURE_NAME`, `EMAIL_FOOTER_NOTE`

## Local time and phone numbers

Use an IANA time zone, local business hours and a calling code without a plus sign.

`BUSINESS_TIMEZONE`, `BUSINESS_HOUR_START`, `BUSINESS_HOUR_END`, `DEFAULT_COUNTRY_CODE`, `IMESSAGE_DEFAULT_COUNTRY_CODE`

## Follow-up intervals

Configured delay values in minutes for steps one through five. Review existing automation before adjusting.

`FOLLOWUP_1_DELAY`, `FOLLOWUP_2_DELAY`, `FOLLOWUP_3_DELAY`, `FOLLOWUP_4_DELAY`, `FOLLOWUP_5_DELAY`

## Email identity

Default mail domain and contact, opt-out and report addresses. SYSTEM settings take priority over corresponding REPORTS sender aliases.

`EMAIL_DEFAULT_DOMAIN`, `CONTACT_EMAIL`, `EMAIL_UNSUBSCRIBE_ADDRESS`, `REPORTS_ADMIN_EMAIL`, `SYSTEM_EMAIL_ACCOUNT_ID`, `REPORTS_SENDER_ACCOUNT_ID`, `SYSTEM_EMAIL_ADDRESS`, `REPORTS_SENDER_EMAIL`

## Mail ingestion

Back up the encryption key separately from the database. Keep inbound secrets private. See [inbound mail](inbound-email-receiver.md) and [delivery events](email-delivery-events.md).

`LEAD_SYNC_ENCRYPTION_KEY`, `EMAIL_VERIFICATION_ENABLED`, `EMAIL_INGRESS_ENABLED`, `EMAIL_INGRESS_SECRET`, `EMAIL_CLOUDFLARE_ACCOUNTS`, `BREVO_WEBHOOK_PUBLIC_URL`, `BREVO_WEBHOOK_SECRET`

## Provider connections

Only use trusted provider URLs. API base overrides affect where credentials are sent. The timeout is in milliseconds.

`META_ACCESS_TOKEN`, `META_APP_SECRET`, `META_GRAPH_API_BASE`, `META_PHONE_NUMBER_ID`, `META_TEMPLATE_LANGUAGE`, `META_TIMEOUT_MS`, `META_WEBHOOK_VERIFY_TOKEN`, `YCLOUD_API_BASE`, `IMESSAGE_WEBHOOK_SECRET`

## WhatsApp sending

Daily totals, first contacts, hourly limits, warmup mode and week, and consecutive error threshold. Leave existing production limits unchanged during setup.

`WA_MAX_MESSAGES_PER_DAY`, `WA_NEW_LEADS_PER_DAY`, `WA_HOURLY_LIMIT`, `WA_WARMUP_MODE`, `WA_WARMUP_WEEK`, `WA_PAUSE_ON_ERROR`

## Template names

Approved templates for first contact and order status changes.

`WA_FIRST_TOUCH_TEMPLATE`, `WA_CAMPAIGN_ORDER_CONFIRMED`, `WA_CAMPAIGN_ORDER_SHIPPED`, `WA_CAMPAIGN_ORDER_DELIVERED`

## Phone codes

Delivery order defaults to whatsapp,email. Configure an approved template and language. Defaults are five minutes, five attempts and five requests per hour. Never enable code echo in production.

`OTP_CHANNEL`, `OTP_WHATSAPP_TEMPLATE`, `OTP_WHATSAPP_TEMPLATE_LANG`, `OTP_TTL_MINUTES`, `OTP_MAX_ATTEMPTS`, `OTP_MAX_REQUESTS_PER_HOUR`, `OTP_DEV_ECHO`

## Website and webhooks

Enable enquiries only for intended origins. Restrict outbound webhook destinations independently.

`WEBSITE_ENQUIRY_ENABLED`, `WEBSITE_ENQUIRY_ORIGINS`, `OUTBOUND_WEBHOOK_TRUSTED_ORIGINS`

## Push

Generate one key pair per deployment. Keep the private key on the server. Set the subject to an operator contact URI.

`WEB_PUSH_PUBLIC_KEY`, `WEB_PUSH_PRIVATE_KEY`, `WEB_PUSH_SUBJECT`

## Recovery

Control heartbeat and wake detection in seconds, initial history in hours and reconciliation intervals and overlap in minutes.

`RUNTIME_RECOVERY_ENABLED`, `RUNTIME_HEARTBEAT_SECONDS`, `RUNTIME_WAKE_GAP_SECONDS`, `RUNTIME_INITIAL_LOOKBACK_HOURS`, `RUNTIME_RECOVERY_OVERLAP_MINUTES`, `RUNTIME_RECONCILE_INTERVAL_MINUTES`

## MCP

Set the public endpoint and allowed dashboard origin. Match service and control credentials only between the intended API and MCP service. See [MCP setup](mcp-dashboard-setup.md).

`MCP_AUTH_MODE`, `MCP_BEARER_TOKEN`, `MCP_CONTROL_SECRET`, `MCP_DASHBOARD_ORIGIN`, `MCP_LEGACY_COMPAT`, `MCP_PUBLIC_URL`, `MCP_SERVICE_TOKEN`, `MCP_WORKSPACE_ID`

## MCP process

Its listening port defaults to 3002. Set its backend URL to the intended API. Store OAuth data in persistent private storage.

`PORT`, `BACKEND_URL`, `OAUTH_PASSWORD`, `OAUTH_STORE_PATH`

## Dashboard build

Public client settings. The API URL controls the development proxy. Leave the Sentry DSN blank to disable client reporting.

`VITE_API_URL`, `VITE_CLERK_PUBLISHABLE_KEY`, `VITE_SENTRY_DSN`, `VITE_SUPPORT_URL`

## Website build

Public API, website and demo links. Never put credentials in these values.

`NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_DEMO_URL`, `NEXT_PUBLIC_MOBILE_DEMO_URL`
