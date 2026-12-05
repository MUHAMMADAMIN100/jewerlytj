---
name: jewelry.tj касса
description: The store's own register, set like a jeweler's vitrine; ivory case, white trays, champagne gold kept for the sale.
colors:
  bg: "oklch(97.4% 0.01 85)"
  bg-subtle: "oklch(94.8% 0.013 83)"
  rail: "oklch(96% 0.012 84)"
  surface: "oklch(99.7% 0.002 90)"
  surface-raised: "oklch(100% 0 0)"
  border: "oklch(90.6% 0.017 82)"
  border-strong: "oklch(83.5% 0.027 80)"
  toggle-off: "oklch(64% 0.014 72)"
  toggle-on: "oklch(62% 0.1 74)"
  text: "oklch(24.5% 0.012 65)"
  text-muted: "oklch(44% 0.014 65)"
  text-faint: "oklch(51% 0.015 68)"
  brand: "oklch(85% 0.058 83)"
  brand-2: "oklch(73.5% 0.085 74)"
  brand-hover: "oklch(81% 0.068 80)"
  brand-soft: "oklch(95.2% 0.026 84)"
  brand-text: "oklch(49% 0.085 68)"
  on-brand: "oklch(24% 0.02 65)"
  ink: "oklch(27% 0.012 65)"
  ink-hover: "oklch(34% 0.014 65)"
  on-ink: "oklch(97.5% 0.012 85)"
  pay: "oklch(86% 0.085 85)"
  pay-2: "oklch(70% 0.11 70)"
  pay-hover: "oklch(83% 0.09 82)"
  on-pay: "oklch(22% 0.025 60)"
  success: "oklch(47% 0.1 160)"
  success-soft: "oklch(95% 0.03 160)"
  warning: "oklch(52% 0.12 55)"
  warning-soft: "oklch(95.5% 0.04 70)"
  danger: "oklch(50% 0.17 18)"
  danger-hover: "oklch(45% 0.17 18)"
  danger-soft: "oklch(95.5% 0.025 18)"
  on-danger: "oklch(100% 0 0)"
  ring: "oklch(63% 0.1 72)"
  overlay: "oklch(30% 0.02 70 / 0.32)"
  chart-1: "#a8803a"
  chart-2: "#3d5fae"
  chart-3: "#23866a"
  chart-4: "#8a4f9c"
  chart-5: "#b5523a"
  chart-6: "#2a8aa8"
typography:
  display:
    fontFamily: "Noto Serif Display, Noto Serif, Georgia, Times New Roman, serif"
    fontSize: "2rem"
    fontWeight: 500
    lineHeight: 1.1
    letterSpacing: "-0.015em"
  money-hero:
    fontFamily: "Noto Serif Display, Noto Serif, Georgia, Times New Roman, serif"
    fontSize: "3.5rem"
    fontWeight: 500
    lineHeight: 1
    letterSpacing: "-0.015em"
    fontFeature: "'lnum' 1, 'pnum' 1"
  money-total:
    fontFamily: "Noto Serif Display, Noto Serif, Georgia, Times New Roman, serif"
    fontSize: "2.125rem"
    fontWeight: 500
    lineHeight: 1
    letterSpacing: "-0.015em"
    fontFeature: "'lnum' 1, 'pnum' 1"
  headline:
    fontFamily: "Noto Serif, Georgia, Times New Roman, serif"
    fontSize: "1.5rem"
    fontWeight: 500
    lineHeight: 1.2
    letterSpacing: "-0.01em"
  title:
    fontFamily: "Noto Serif, Georgia, Times New Roman, serif"
    fontSize: "1.25rem"
    fontWeight: 500
    lineHeight: 1.2
    letterSpacing: "-0.01em"
  body:
    fontFamily: "Onest, ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Onest, ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 500
    lineHeight: 1.4
  wordmark:
    fontFamily: "Noto Serif Display, Noto Serif, Georgia, serif"
    fontSize: "15px"
    fontWeight: 500
    letterSpacing: "0.22em"
rounded:
  sm: "3px"
  xl: "12px"
  2xl: "16px"
  card: "20px"
  3xl: "24px"
  full: "9999px"
spacing:
  unit: "4px"
  xs: "8px"
  sm: "12px"
  md: "16px"
  lg: "20px"
  xl: "24px"
components:
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.on-ink}"
    rounded: "{rounded.full}"
    padding: "0 16px"
    height: "48px"
  button-primary-hover:
    backgroundColor: "{colors.ink-hover}"
  button-pay:
    backgroundColor: "{colors.pay}"
    textColor: "{colors.on-pay}"
    rounded: "{rounded.full}"
    height: "64px"
    padding: "0 32px"
  button-pay-hover:
    backgroundColor: "{colors.pay-hover}"
  button-secondary:
    backgroundColor: "{colors.surface-raised}"
    textColor: "{colors.text}"
    rounded: "{rounded.full}"
    padding: "0 16px"
    height: "48px"
  button-gold:
    backgroundColor: "{colors.surface-raised}"
    textColor: "{colors.brand-text}"
    rounded: "{rounded.full}"
    padding: "0 16px"
    height: "48px"
  button-gold-hover:
    backgroundColor: "{colors.brand-soft}"
  button-danger:
    backgroundColor: "{colors.danger}"
    textColor: "{colors.on-danger}"
    rounded: "{rounded.full}"
    height: "48px"
  chip:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text-muted}"
    rounded: "{rounded.full}"
    padding: "0 16px"
  chip-active:
    backgroundColor: "{colors.brand}"
    textColor: "{colors.on-brand}"
    rounded: "{rounded.full}"
  input:
    backgroundColor: "{colors.bg-subtle}"
    textColor: "{colors.text}"
    rounded: "{rounded.xl}"
    height: "48px"
    padding: "0 14px"
  input-focus:
    backgroundColor: "{colors.surface-raised}"
  card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.card}"
    padding: "20px"
  dialog:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.3xl}"
    padding: "16px 20px"
  keypad-key:
    backgroundColor: "{colors.surface-raised}"
    textColor: "{colors.text}"
    typography: "{typography.headline}"
    rounded: "{rounded.2xl}"
    height: "56px"
  badge-neutral:
    backgroundColor: "{colors.bg-subtle}"
    textColor: "{colors.text-muted}"
    rounded: "{rounded.full}"
    padding: "2px 10px"
  nav-item-active:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.full}"
    height: "44px"
---

# Design System: jewelry.tj касса

## Overview

**Creative North Star: "The Jeweler's Vitrine"**

The register is set like a jewelry display case. The ground is ivory, like the case lining. Content sits on white trays edged with a champagne hairline, under warm, low shadows, so each tray rests on the case. Text and everyday primary actions are graphite, the colour of ink on a price tag. Champagne gold is the jewel in the case. It is spent only where a sale happens (Pay), on whatever is currently chosen, and on the diamond mark. The rest of the screen stays quiet so gold reads as meaning, not decoration.

Density is high and calm. A cashier needs to see many products at once on a phone held in one hand, so the scale is tight (4px unit) but no target falls below 44px. Headings, the wordmark and large sums use a high-contrast display serif, which gives the counter its vitrine character. All working text uses a plain, sturdy sans. Motion is expressive but fast. It uses an expo ease-out, a soft spring for windows and for whatever is chosen, cascading lists, and counted sums. The signature moment is the sale seal: the diamond draws itself in gold strokes, a glint crosses it, and the change counts up. The system is light only. Receipts and labels print in black and white.

It rejects the grey SaaS dashboard and the old night-navy look with gold blobs.

**Key Characteristics:**
- Ivory ground, white trays, champagne hairlines, warm low shadows.
- Graphite ink for text and ordinary primary buttons.
- Gold only on Pay, active selection and the diamond mark.
- Display serif for screen titles, totals and the wordmark. Onest sans for everything that is worked with.
- Gemstone semantics: emerald, topaz, ruby, with sapphire among the chart colours.
- Pills everywhere a finger presses, softly rounded trays everywhere content rests.
- Opaque chrome: no frosted glass on headers or navigation.

## Colors

A warm, low-chroma ivory-and-graphite palette, with a single champagne gold accent that is rationed by meaning.

### Primary
- **Champagne** (`brand`) to **Old Gold** (`brand-2`): a 140° gradient that fills the active chip, the current page in pagination, the chosen payment mode, PIN dots and the small facet diamond on the active rail item. Text on it is `on-brand` graphite.
- **Pay Gold** (`pay` → `pay-2`): the richest gold on screen, a 120° gradient with a white top sheen and a warm glow. It is used only on the Pay button.
- **Bronze** (`brand-text`): gold dark enough to be text (≥4.5:1 on white). Used for active nav icons and labels, gold-outline buttons, check marks, and empty-state icons.
- **Champagne Soft** (`brand-soft`): the satin wash behind totals, highlighted list rows and the mobile nav pill.

### Secondary
- **Graphite Ink** (`ink`, hover `ink-hover`): the fill of every ordinary primary button, and of counters such as the cart badge. It keeps gold free for Pay.

### Tertiary (gemstones)
- **Emerald** (`success` / `success-soft`): paid, received, in stock.
- **Topaz** (`warning` / `warning-soft`): low stock, offline, pending.
- **Ruby** (`danger` / `danger-hover` / `danger-soft`): errors, debts, destructive actions, out-of-stock counts.
- **Chart set** (`chart-1` … `chart-6`): cash in gold, then sapphire, emerald, amethyst, carnelian and teal. Use it for payment-method series only.

### Neutral
- **Ivory Ground** (`bg`): the app background, dialog footers (at 60%) and the status-bar shade.
- **Ivory Subtle** (`bg-subtle`): quiet input fills, ghost hovers, segmented-control wells and skeletons.
- **Ivory Rail** (`rail`): the desktop side rail.
- **Tray White** (`surface`, `surface-raised`): cards, dialogs, sticky headers, the bottom nav, menus and keypad keys.
- **Champagne Hairline** (`border`, `border-strong`): every border, used instead of a grey line. `border-strong` covers hover states and scrollbars.
- **Graphite Text** (`text`, `text-muted`, `text-faint`): `text-faint` never goes lighter than 51% L, because captions sit on both white and ivory.
- **Toggle Tracks** (`toggle-off`, `toggle-on`): switch tracks. Each holds ≥3:1 against white.
- **Focus Ring** (`ring`): a warm gold 2px outline with a 2px offset.

### Named Rules
**The Jewel In The Case Rule.** Solid gold fill appears only on Pay, on the currently chosen thing (chip, page, payment mode, nav pill, PIN dot) and on the diamond mark. Quantity steppers, badges, counters and ordinary primary buttons are neutral or graphite. If gold is on screen and nothing is selected or being paid for, it is wrong.

**The One Bright Spot Rule.** On the register, Pay is the single brightest and richest object. No other element uses the `pay` gradient or the `glow-pay` shadow.

**The Paper Is Paper Rule.** Print output is black on white. Vitrine colours never reach the receipt or the label.

## Typography

**Display Font:** Noto Serif Display (with Noto Serif, Georgia)
**Small-serif Font:** Noto Serif (with Georgia)
**Body Font:** Onest (with ui-sans-serif, system-ui)

**Character:** A contrasty vitrine serif engraves the titles and the sums, and a clean contemporary sans does the work. Every face renders the Tajik letters ғ ӣ қ ӯ ҳ ҷ.

### Hierarchy
- **Display** (500, 2rem, 1.1, -0.015em): screen titles in sticky page headers.
- **Money Hero / Money Total** (500, 3.5rem / 2.125rem, line-height 1, lining proportional figures): the sale-seal change, the cart total and the payment total.
- **Headline** (Noto Serif 500, 1.5rem, 1.2, -0.01em): dialog titles, and the cart heading.
- **Title** (Noto Serif 500, 1.25rem, 1.2): card titles. Empty-state titles use 1.125rem.
- **Body** (Onest 400, 16px, 1.5): all working text. Buttons are 600, and Pay is 700 at 1.125rem with tight tracking.
- **Label** (Onest 500, 0.875rem): field labels, always visible above the field and never only a placeholder. Hints and captions are `text-faint`.
- **Wordmark** (display serif 500, 15px, 0.22em tracking): JEWELRY.TJ in the rail and on the login logo. This is the logo only.

### Named Rules
**The Thin Hairline Rule.** Noto Serif Display is used only at 2rem and above. Below that, titles switch to Noto Serif, because Display's hairlines vanish at 20–28px.

**The Honest Figures Rule.** Every sum, quantity and time uses lining, proportional figures (`lnum`, `pnum`). Onest's tabular figures misread "108.00" as "1 08.00".

## Layout

The desktop register is three columns: a fixed 256px ivory rail (`lg` and up), the scrolling catalogue of trays in the centre, and a white cart tray on the right with the serif total and Pay at the bottom. Phones replace the rail with a fixed bottom nav (min 64px tall, labels at 11px) and open dialogs as bottom sheets. Breakpoints are Tailwind's defaults: `sm` 640px switches sheets to centred dialogs, and `lg` 1024px brings in the rail.

The spacing unit is 4px. Page headers pad 16px (24px from `lg`). Cards pad 16px (20px from `sm`). Dialog bodies pad 16px vertically and 20px horizontally. Chip rows gap 12px and scroll sideways rather than wrap. Safe areas are always added on top of base padding, never substituted for it. Touch targets start at 44px, standard buttons and fields are 48px, and Pay is 56–64px.

## Elevation & Depth

Depth comes from a hybrid: tonal layering (ivory ground, white tray) plus warm, low, brown-tinted shadows. A tray lies on the vitrine; it does not hover over it. Chrome (sticky headers, the bottom nav) is opaque white with a hairline border, never translucent. The dialog scrim is a warm 32% graphite with a light 3px blur.

### Shadow Vocabulary
- **Card** (`elev-1`: `0 1px 1px oklch(40% 0.03 70 / 0.04), 0 2px 10px -4px oklch(40% 0.04 70 / 0.1)`): trays, chips, secondary buttons and keypad keys at rest.
- **Raised** (`elev-2`: `0 1px 2px oklch(40% 0.03 70 / 0.05), 0 12px 28px -12px oklch(40% 0.05 70 / 0.2)`): the hover state of secondary buttons.
- **Float** (`elev-3`: `0 2px 6px oklch(35% 0.03 70 / 0.06), 0 30px 70px -20px oklch(35% 0.05 70 / 0.32)`): dialogs, menus, select lists and toasts.
- **Brand glow** (`0 8px 20px -10px oklch(62% 0.1 72 / 0.55)` plus an inset top highlight): under the active gold selection.
- **Pay glow** (`0 12px 26px -12px oklch(58% 0.12 66 / 0.6)` plus inset highlights): Pay only.
- **Gold hairline** (`inset 0 0 0 1px oklch(76% 0.07 78 / 0.65)`): the segmented-control thumb, the mobile nav pill and empty-state medallions. `ring-gold` adds a 4px ivory gap around avatars.

### Named Rules
**The Resting Tray Rule.** Shadows are warm (hue 65–72) and pulled in with negative spread. A neutral grey or black shadow breaks the vitrine.

**The Opaque Chrome Rule.** Headers and navigation are solid `surface`. No backdrop-filter on chrome.

## Shapes

Anything a finger presses is a pill: buttons, chips, segmented controls, nav items, pagination and badges (full radius). Anything that holds content is a softly rounded tray: inputs and menu rows at 12px, keypad keys, toasts and lists at 16px, cards at 20px, and dialogs and sheets at 24px (top corners only on a phone sheet). The diamond is the one sharp form. It appears as a 45°-rotated square with a 1–3px radius for the active-item facet and PIN dots, and as the line-drawn faceted gem in the mark. The login screen carries a faint champagne facet drawing (20% opacity, radially masked) as its only background ornament.

## Components

### Buttons
Tactile pills that press in.
- **Shape:** full pill. Heights are 44 / 48 / 56 / 64px (sm / md / lg / xl), with 44px and 56px square icon buttons.
- **Primary:** graphite ink with ivory text, a 1px inset top highlight and a soft dark drop shadow.
- **Pay:** the pay-gold gradient with a white sheen, `on-pay` text at 700 weight, and the pay glow. A single glint sweeps across it once (1.3s, 0.3s delay) when it appears or becomes enabled, and never loops. When disabled it loses the glow and is desaturated.
- **Secondary:** a white tray button with a hairline border and the card shadow. On hover it gets the strong border and the raised shadow.
- **Gold outline:** a white button with a 55% old-gold border and bronze text, for secondary brand actions. It turns champagne-soft on hover.
- **Ghost / Outline / Danger / Danger-soft:** quiet ivory hover, a strong-border outline, a ruby fill, and a ruby-soft fill.
- **States:** hover lifts 1px (primary, Pay), active scales to 0.97, focus shows the gold ring, disabled sits at 45% opacity. Transitions take 200ms on the expo ease-out.

### Chips
- **Style:** a 36px pill with a white fill, hairline border, card shadow and muted 600 text.
- **Selected:** the champagne gradient fill, a 50% old-gold border, graphite text and the brand glow. Selection is announced with `aria-pressed`.

### Segmented Control
An ivory-subtle pill well holding a white thumb with the gold hairline. The thumb slides to the chosen option on a 500ms spring. The first position is placed without animating.

### Switch
A 48×28 track in `toggle-off` / `toggle-on` with a white 24px thumb that springs across. The whole labelled row is the hit area.

### Cards / Containers
- **Corner Style:** 20px.
- **Background:** `surface`, with a hairline border and the card shadow.
- **Header:** a Noto Serif 1.25rem title over an 80% hairline divider.
- **Totals panel:** a satin gradient (`brand-soft`, lighter at the top-left) for the cart sum and the chosen state.
- **Empty states:** an 80px satin medallion with a gold hairline and a bronze line icon, which seals in with a spring. A serif title and a muted hint sit below it.
- **Skeletons:** a champagne shimmer moving across ivory-subtle (1.6s linear).

### Inputs / Fields
- **Style:** 48px tall (64px with display-serif digits for money fields), 12px radius, an 80% ivory-subtle fill and a hairline border. The label is always visible above the field.
- **Focus:** the border turns old gold, the fill turns white, and a 4px champagne ring at 30% appears.
- **Error:** a ruby border and ring, with the message directly under the field. Disabled fields sit at 50% opacity.

### Navigation
- **Desktop rail:** ivory, 256px wide, with the mark and wordmark at the top. Items are 44px pills in 15px Onest. The active item gets a white tray pill (hairline border, card shadow) that slides on a 500ms spring, a bronze icon, 600 text and a small gold facet diamond on the right.
- **Phone bottom nav:** opaque white with a hairline top. The active tab sits on a satin pill with a gold hairline that slides between tabs, and its icon and label are bronze. The cart counter is a graphite badge that pops when an item is added.

### Dialogs
Centred trays (24px radius, float shadow) on a desktop. On a phone they become bottom sheets with a drag handle, unless the dialog is centred for reading. They enter on a spring (420ms, `translateY(14px) scale(0.96)` to rest), and sheets slide up over 460ms. The content has no exit animation, so a closing window never swallows Escape or clicks. The overlay fades out over 160ms with pointer-events off. The close button is a 44px pill that rotates 90° on hover. The footer sits on ivory at 60% over a hairline.

### Keypad
56px keys at 16px radius in white with the card shadow. Digits are in the display serif at 1.75rem. When pressed a key scales to 0.95, takes an old-gold border and a champagne-soft fill, and loses its shadow.

### Sale Seal (signature)
After a sale, the gem glyph draws its outline and then its facets in gold strokes (0.9s, with the facets 0.35s later). It seals in on a spring (scale 0.6 and −8° to rest), a glint crosses it after 0.75s, and the change counts up in Money Hero over 520ms.

### Motion
Easing is `cubic-bezier(0.16, 1, 0.3, 1)` (expo out) by default, and `cubic-bezier(0.34, 1.32, 0.64, 1)` (soft spring) for windows and whatever is chosen. Lists cascade at 35ms steps, capped at 12 children. A page change rises 12px out of a 2px blur over 380ms with `backwards` fill, so no transform or filter stays on the page. A row that was just added flashes champagne for 0.9s. Errors shake for 0.42s. Reduced motion collapses all of this to near-instant changes of colour and opacity.

## Do's and Don'ts

### Do:
- **Do** keep solid gold to Pay, the current selection and the diamond mark. Steppers, badges and counters stay neutral or graphite (`ink`).
- **Do** set screen titles and large sums in Noto Serif Display, and dialog and card titles in Noto Serif. Everything worked with is Onest.
- **Do** use lining proportional figures (`lnum`, `pnum`) on every number.
- **Do** edge trays with the champagne hairline (`border`) and the warm `elev-1` shadow, never a grey line.
- **Do** keep chrome opaque `surface` with a hairline border.
- **Do** start every touch target at 44px and add safe-area insets on top of base padding.
- **Do** let Pay glint once when it becomes enabled, never on a loop.
- **Do** honour reduced motion by keeping only short changes of opacity and colour.
- **Do** print receipts and labels black on white.

### Don't:
- **Don't** add a dark theme. The system is light only.
- **Don't** use the `pay` gradient or `glow-pay` anywhere but the Pay button.
- **Don't** fill quantity steppers, status badges or the cart counter with gold.
- **Don't** put backdrop-blur or translucency on headers or the bottom nav.
- **Don't** use Noto Serif Display below 2rem. Its hairlines break at 20–28px.
- **Don't** use a typeface that lacks ғ ӣ қ ӯ ҳ ҷ (Playfair, Bodoni Moda, Prata and Marcellus all fail).
- **Don't** animate a dialog's exit, and don't leave the overlay clickable while it fades.
- **Don't** use cool grey or pure-black shadows, or navy grounds.
