# Marketing site and WhatsApp automation guide

The homepage shows three fictional sales conversations. Selecting a contact switches the channel, messages, and lead details locally. The example has no composer and sends nothing. The demo link opens the separate demo workspace. The product tour uses the existing product captures with sample data.

The setup section links to self-hosting, managed setup and the operator-managed sign-in pilot. Pairing is a pilot for existing installations. The [automation guide](../website/app/whatsapp-automation/page.tsx) walks through permission, first contact, delivery and cancellation on reply. The guide distinguishes a webhook test from a live message to a number the reader controls.

## Verification

Run the following from the repository root with dependencies installed.

```sh
(cd website && node scripts/check-mcp-tools.mjs && npm run build && npm run check:export)
node --test test/siteAnalyticsConsent.test.js test/websiteSitemapAndInstall.test.js
```

The export check covers one primary heading, consecutive heading levels, unique metadata, canonical URLs, sitemap coverage, social images, structured data and internal links. The 60 and 160 character limits are editorial targets for titles and descriptions.

Check keyboard navigation at phone and desktop widths. Select the email contact with Enter, change product tabs with arrow keys, open a question and dismiss the menu with Escape. Test the analytics prompt on a configured domain. It stays disabled on preview hosts.

| View | Previous | Updated |
| --- | --- | --- |
| Desktop | [Before](screenshots/website-motion/before-1440.png) | [After](screenshots/website-motion/after-1440.png) |
| Phone | [Before](screenshots/website-motion/before-390.png) | [After](screenshots/website-motion/after-390.png) |

This change affects only the static marketing site. Existing installations, customer data, login routes, message delivery and API behavior are unchanged. To roll back the site, restore the previous Pages deployment and revert the website change before the next export.

## Second visual review

Use the header search button or Control/Command + K to find a page. Search matches the local route catalogue. The integrations directory also filters by provider and category. The homepage quote walkthrough is entirely local, including the simulated reply.

The pricing and service links preselect the relevant service on the setup form. Optional details expand separately. The three required fields are name, work email and company. Test submissions with a stubbed response to keep test data out of live intake.

The full-page review covered every sitemap page and the 404 at desktop and phone widths. Browser checks at 320, 390 and 1440 pixels cover page width and automated accessibility. The screenshots below show the integration directory before and after the second pass.

| View | First preview | Updated |
| --- | --- | --- |
| Desktop | [Before](screenshots/website-audit/before-1440.jpg) | [After](screenshots/website-audit/after-1440.jpg) |
| Mobile | [Before](screenshots/website-audit/before-390.jpg) | [After](screenshots/website-audit/after-390.jpg) |
