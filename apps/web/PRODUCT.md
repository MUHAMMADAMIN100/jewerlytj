<!-- impeccable:product-schema 1 -->
# jewelry.tj — касса

## Platform
web (React PWA, installed on phones and used in desktop browsers)

## Users
- **Owner** of the jewelry store jewelry.tj in Dushanbe: sets up products, prices, staff, payment channels, reads reports and cash-flow, closes the day. Uses a desktop or laptop at the counter and a phone away from it.
- **Cashiers**: sell at the counter, mostly on a phone or tablet, sometimes with a USB barcode scanner on a desktop. They look at the customer more than at the screen, and work full shifts.

## Product Purpose
A point-of-sale and back office for one jewelry store: sell (cash, bank channels, debt with prepayment), return, take orders, receive stock and purchases, record expenses, run shifts with expected cash, and report revenue, margin and debts.

## Positioning
The store's own register, not a generic SaaS: it carries the store's name and mark, prints its receipts, and speaks the staff's languages (Russian and Tajik).

## Operating Context
- Bright retail light at a jewelry counter; daytime use; customers sometimes see the screen.
- Phone in one hand during a sale; desktop with scanner for heavy days.
- Unstable mobile internet: realtime sync and an offline banner exist.
- Money is shown in somoni with two decimals; amounts must read unambiguously.

## Capabilities and Constraints
- UI languages: Russian and Tajik. Every font must render the Tajik letters ғ ӣ қ ӯ ҳ ҷ.
- Receipt and label printing go through the browser and stay black and white.
- Installed PWA on iPhone and Android: safe areas, status bar shade, bottom navigation on phones.
- 250 end-to-end tests drive the UI by role, label and text; navigation, sections, button names and flows must stay stable.
- Touch targets at least 44 px.

## Brand Commitments
- Name: jewelry.tj. Mark: a faceted diamond.
- Light only (owner decision, 2026-12-05): ivory ground, white surfaces, champagne gold accent, graphite text. No dark theme.
- Serif for headings, the logo and large sums; a sans for working text.
- Motion is expressive but never slows the cashier, and honours reduced motion.

## Evidence on Hand
The working app (all screens), its seed catalog, the deployed site, and the live real-user walkthrough in e2e-live.

## Product Principles
1. The sale comes first: the pay action is the one bright spot on the register screen.
2. Numbers are sacred: sums are large, aligned, never truncated, never ambiguous.
3. One vocabulary everywhere: the same button, field, chip and dialog on every screen.
4. Calm luxury, not decoration: the jewelry world shows in material and detail, never in noise.

## Accessibility & Inclusion
WCAG AA contrast on every text and control, visible keyboard focus, screen-reader labels on icon buttons, reduced-motion path for every animation, two UI languages.
