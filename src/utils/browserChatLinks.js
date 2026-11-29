// A link is a bearer credential. Providers need the complete link, while the
// CRM only needs a record of what was sent. Store a non-clickable placeholder.
const privateChatLink = /https?:\/\/[a-z0-9.:[\]-]{1,255}\/chat(?:\/widget\/[a-z][a-z0-9-]{0,39})?#[a-z0-9_-]{43}(?![a-z0-9_-])/gi;

export function redactBrowserChatLinks(text) {
  return text?.replace(privateChatLink, '[Private Browser chat link]');
}
