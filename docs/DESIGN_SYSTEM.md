# Speaklyt Design System

> Turn every conversation into clarity.

This is the source of truth for the landing page (`apps/web/src/app/(marketing)` or `page.tsx`) and the app UI. Tokens live in `apps/web/src/app/globals.css`, brand components in `apps/web/src/components/brand/`. **Do not hard-code colours, fonts or shadows.** Use the token utilities below. If something isn't covered, pick the quieter option.

---

## 1. Brand principles

1. **Clarity over decoration.** Every element shows information or helps someone act. No ornamental icons, blobs, gradients or AI sparkles.
2. **Editorial confidence.** Big serif headlines, short sentences, lots of air on the landing page. In the app, dense and calm, like a well-set document.
3. **Evidence first.** Facts the AI pulls from a meeting always show *where they came from* (quote + timestamp). Suggestions are labelled as suggestions. Users should never have to guess which is which.
4. **Warm, human, precise.** Warm paper background, charcoal ink, one forest-green accent. Plain microcopy, no hype.
5. **Local and trustworthy.** Privacy is a feature. Say it plainly and show it (on-prem badge, "processed on your server").

**Anti-patterns (rejected in review):** purple/blue gradients, glassmorphism or backdrop-blur panels (except the sticky nav, see §10), a card around everything, 4 identical KPI cards, icon-in-a-circle feature grids, stock or AI illustrations, fake charts on the landing page, bounce/spring/parallax animations, centered text blocks longer than 2 lines.

---

## 2. Color

All values are in `globals.css` (`:root` + `.dark`). Use them as Tailwind utilities: `bg-background`, `text-muted-foreground`, `bg-success-subtle text-success-fg`, `border-border-strong`, etc.

> **Note:** shadcn's `accent` is a **neutral hover surface**, not the brand colour. The brand colour is `primary`. For a green tint use `bg-brand-subtle text-brand-subtle-foreground`.

### 2.1 Core tokens

| Token | Light | Dark | Use |
|---|---|---|---|
| `background` | `#FBFAF7` oklch(0.984 0.004 85) | `#161412` oklch(0.185 0.005 75) | Page canvas (warm paper) |
| `foreground` | `#1B1916` | `#EBE9E5` | Body text, headings. 16.7:1 / 15.1:1 |
| `card` / `popover` | `#FEFEFC` | `#1D1B18` / `#211F1C` | Raised surfaces: cards, menus, dialogs |
| `surface-sunken` | `#F4F2EE` | `#12110F` | Wells: transcript gutter, code, upload dropzone, preview frames |
| `muted` / `secondary` | `#F3F0EC` | `#24221F` | Quiet fills: skeletons, inactive tab track, secondary buttons |
| `muted-foreground` | `#68645E` (5.6:1) | `#A19E99` (6.5:1+) | Secondary text, meta, labels. AA for body |
| `subtle-foreground` | `#898581` (3.5:1) | `#7D7A75` | **Icons, disabled, decoration only. Never for readable text.** |
| `primary` | **`#205B44`** forest green | `#6FBE9A` | The single accent: primary buttons, links, active nav, played waveform, focus ring |
| `primary-foreground` | `#F6FCF7` (7.7:1 on primary) | `#071A13` (8.1:1) | Text on primary |
| `brand-subtle` / `-foreground` | `#E1F3E8` / `#164A37` (8.8:1) | `#152C22` / `#94D5B5` | Active nav item tint, selected rows, brand chips |
| `accent` | `#F0EDE7` | `#272421` | Hover surface (menus, ghost buttons, rows) |
| `border` | `#E2DFDB` | `#2E2B28` | Hairlines, dividers, card outlines |
| `border-strong` | `#D2CEC8` | `#3D3A36` | Inputs on hover, emphasized dividers, dropzone dash |
| `input` | `#DAD6D1` | `#383531` | Input borders |
| `ring` | = primary | = primary | Focus outline |
| `destructive` | `#BD3931` (5.3:1) | `#E66F62` | Destructive actions, form errors |

### 2.2 Status palette

Each status has three tokens: `X` (solid: dots, icons, bars), `X-subtle` (badge/background tint), `X-fg` (text on subtle; all ≥ 6:1 in both themes).

| Status | Solid (light) | Subtle / fg (light) | Meaning |
|---|---|---|---|
| `success` | `#2A7449` | `#E0F5E6` / `#175533` | Completed, done, positive |
| `info` | `#3D6F8C` (slate blue) | `#E4F1F9` / `#20536E` | In progress, processing |
| `warning` | `#CB882E` | `#FDEFD2` / `#7D4F1B` | Needs attention, mixed sentiment |
| `danger` | `#BD3931` | `#FFEAE7` / `#9E2D26` | Failed, negative, overdue |
| `neutral` | `#898581` | `#EFECE8` / `#59554F` | Queued, open, cancelled, neutral |

Insight & transcript tokens: `evidence` (= primary; left rule of quotes), `suggestion` / `suggestion-subtle` / `suggestion-fg` (warm ochre, for AI suggestions), `highlight` (search match, `#F7E59F`), `highlight-active` (current match, `#F8C655`), `waveform` (unplayed bars), `waveform-played` (= primary).

**Rules**
- Never communicate status with colour alone: always a label, and a dot/icon shape where space is tight.
- Green appears in two roles (brand `primary`, `success`). Keep primary for *actions/selection* and success for *outcomes*. Never put a primary button inside a success-tinted area.
- Status colour lives in small things (dots, badges, 2px bars, icons). Don't tint whole rows or cards, except a failed meeting's error panel (`bg-danger-subtle`).
- Text on any tinted background uses its `-fg` token, never the solid.

### 2.3 Status mapping

**Meeting status** (`StatusBadge`, see §6.4):

| Status | Token | Indicator | Label EN / AZ |
|---|---|---|---|
| `QUEUED` | neutral | hollow dot `ring-1 ring-neutral` | Queued / Növbədə |
| `PROCESSING` | info | pulsing dot (static in reduced motion) + stage text | Processing / Emal olunur |
| ↳ `PREPARING_AUDIO` | info | stage 1 of 4 | Preparing audio / Audio hazırlanır |
| ↳ `TRANSCRIBING` | info | stage 2 of 4 + % | Transcribing / Transkripsiya edilir |
| ↳ `ANALYZING` | info | stage 3 of 4 | Analyzing / Təhlil edilir |
| ↳ `GENERATING_INSIGHTS` | info | stage 4 of 4 | Generating insights / Nəticələr hazırlanır |
| `COMPLETED` | success | solid dot | Ready / Hazırdır |
| `FAILED` | danger | `CircleAlert` icon 14px | Failed / Uğursuz oldu |
| `CANCELLED` | neutral | `CircleSlash` icon 14px, text `muted-foreground` | Cancelled / Ləğv edildi |

In lists, PROCESSING shows the *stage* label ("Transcribing · 42%"), not the generic word.

**Action item status:** `OPEN` neutral (empty checkbox), `IN_PROGRESS` info (half-filled circle icon `CircleDashed`/`LoaderCircle` static + "In progress"), `DONE` success (checked, title `line-through text-muted-foreground`). Overdue due date → `text-danger-fg`.

**Sentiment:** positive → success, neutral → neutral, negative → danger, mixed → warning. Render as a dot + word ("● Positive"), or in the sentiment timeline as a 4px bar segment. Never emoji.

### 2.4 Charts

Categorical order: `chart-1` forest, `chart-2` ochre, `chart-3` slate blue, `chart-4` clay, `chart-5` sage. Single-series charts always use `chart-1`. Sentiment charts use the sentiment mapping above, **not** chart-N.

---

## 3. Typography

| Role | Family | Variable | Utility |
|---|---|---|---|
| UI + body | **Inter** (variable, opsz axis) | `--font-inter` | `font-sans` (default) |
| Editorial display | **Source Serif 4** (variable, opsz, + italic) | `--font-source-serif` | `font-display` |
| Timestamps, durations, data | **Geist Mono** | `--font-geist-mono` | `font-mono`, `timestamp` |

All three are loaded with subsets `latin`, `latin-ext`, `cyrillic`. Coverage of ə Ə ğ Ğ ı İ ö ü ş ç and Cyrillic was **verified against each font's cmap** (Instrument Serif, Newsreader and Fraunces were rejected: no ə and/or no Cyrillic). Turkish is covered by latin-ext.

`font-display` is **for the landing page and auth screens only** (hero, section headlines, big pull quotes). The app uses Inter everywhere. Optional exception: the meeting title on the meeting detail page may use `font-display text-h1`.

### Scale (utilities defined in `@theme`)

| Utility | Size / line-height | Weight & family | Use |
|---|---|---|---|
| `text-display-xl` | clamp 44→80px / 1.02, −0.025em | `font-display font-normal` | Landing hero only |
| `text-display` | clamp 36→56px / 1.06, −0.02em | `font-display font-normal` | Landing section headlines |
| `text-h1` | 28 / 34, −0.02em | `font-semibold` | App page titles |
| `text-h2` | 22 / 28 | `font-semibold` | Section titles, dialog titles |
| `text-h3` | 17 / 24 | `font-semibold` | Panel / block titles |
| `text-h4` | 15 / 22 | `font-medium` | Row titles, card titles |
| `text-body-lg` | 17 / 28 | `font-normal` | Landing paragraphs, transcript (reading mode) |
| `text-body` | 15 / 24 | `font-normal` | **Default app body**, transcript text |
| `text-small` | 13 / 20 | | Meta, table cells, help text, buttons (`text-sm` 14px is fine too, shadcn default) |
| `text-caption` | 12 / 16 | | Badges, chart axes, footnotes |
| `eyebrow` | 12 / 16, 0.08em, uppercase, medium | | Section labels ("HOW IT WORKS"). CSS uppercase is locale-aware because `<html lang>` is set (az: i → İ); verify in QA. |
| `timestamp` | 12 mono, tabular | | `00:14:32`, durations |

Rules: max line length 68ch for prose (`max-w-[68ch]`). Use `tabular-nums` for any number that updates or aligns. Weights: 400, 500, 600 only (serif display: 400, italic 400 for one emphasized word max). Never letter-space body text. Headline case: sentence case in both languages.

---

## 4. Spacing, layout & breakpoints

Base unit 4px (Tailwind spacing). Rhythm in the app: 4 / 8 / 12 / 16 / 24 / 32. Landing section padding: `py-24 md:py-32` (never more than `py-40`).

### Breakpoints

| Name | Min | What changes |
|---|---|---|
| base | 0 | App: top bar + bottom tab bar, single column, list rows stack meta under title. Landing: single column, preview simplified. |
| `xs` | 416px | Minor: 2-up stat strip becomes possible |
| `sm` | 640px | Forms become 2-column where paired (name/email). |
| `md` | 768px | Landing: 2-column compositions. App: stat strip 4-up, meeting rows show columns. Bottom bar remains. |
| `lg` | 1024px | **App: persistent sidebar appears, bottom bar disappears.** Meeting detail: 2 panes (transcript + insights). |
| `xl` | 1280px | Meeting detail insights panel widens to 420px. |

### App shell

```
┌──────────────┬──────────────────────────────────────────────┐
│ Sidebar 240  │ Topbar 56 (sticky, border-b)                 │
│ bg-sidebar   ├──────────────────────────────────────────────┤
│ border-r     │ main#main  px-4 md:px-6 lg:px-8 py-6 lg:py-8 │
│              │   max-w-(--content-max) = 1152px, mx-0       │
└──────────────┴──────────────────────────────────────────────┘
```

- **Sidebar** `w-(--sidebar-width)` = 240px, `fixed inset-y-0 left-0 hidden lg:flex flex-col bg-sidebar border-r border-sidebar-border`. Content: Logo (`size="sm"`) row `h-14 px-4`; **New meeting** button full width (`variant="default" size="lg" className="w-full justify-start"` with `Plus` icon, `⌘U`/`N` kbd hint at right in `text-primary-foreground/70`); nav: Overview (`LayoutGrid`), Meetings (`AudioLines`), Action Items (`ListChecks`, open count at right in `timestamp`), Analytics (`ChartNoAxesColumn`), Settings (`Settings`) pinned at bottom above the user menu. Main area `lg:pl-(--sidebar-width)`.
- **Nav item**: `flex h-8 items-center gap-2.5 rounded-md px-2.5 text-small font-medium text-muted-foreground hover:bg-sidebar-accent hover:text-foreground`, active: `bg-brand-subtle text-brand-subtle-foreground` + `aria-current="page"`. Icons `size-4`, stroke 1.75.
- **Topbar** `sticky top-0 z-30 h-(--topbar-height) border-b bg-background/95 backdrop-blur-sm` (the only allowed blur): breadcrumb/page title on the left, search (`⌘K` opens `Command` dialog), language switch (EN/AZ), user avatar on the right.
- **Content width**: list pages `max-w-(--content-max)`; meeting detail full width (two panes); settings `max-w-3xl`.
- **Mobile (< lg)**: topbar shows Logo mark + page title + avatar. **Bottom tab bar** `fixed inset-x-0 bottom-0 h-(--mobile-nav-height) border-t bg-background pb-[env(safe-area-inset-bottom)] grid grid-cols-5`: Overview, Meetings, **New** (centre, `size-11 rounded-full bg-primary text-primary-foreground` button, the only circle in the UI), Actions, More (Sheet with Analytics, Settings, language, sign out). Each tab: icon + 11px label, min 44×44 hit area. Add `pb-[calc(var(--mobile-nav-height)+env(safe-area-inset-bottom)+1rem)]` to `main` below lg.
- **Meeting detail**: `lg:grid lg:grid-cols-[minmax(0,1fr)_380px] xl:grid-cols-[minmax(0,1fr)_420px]`; left = player + transcript (scrolls), right = insights (sticky, `lg:sticky lg:top-(--topbar-height) lg:h-[calc(100dvh-var(--topbar-height))] overflow-y-auto border-l`). On mobile: Tabs (Summary · Transcript · Actions · Insights) with the player docked at the bottom above the tab bar.

### Landing container
`container-page` utility = `max-w-[76rem] mx-auto px-4 sm:px-6 lg:px-8`. Reading blocks narrow to `max-w-2xl`.

---

## 5. Radius, borders, shadows, surfaces

- `--radius` = 8px. `rounded-md` (6.4px) inputs/buttons/badges, `rounded-lg` (8px) cards, menus, rows with hover, `rounded-xl` (11px) dialogs & landing preview frame. Badges `rounded-md` (not pills). Pills (`rounded-full`) only for: avatar, status dot, mobile New button, segmented language chips on the landing page.
- **Borders do the work, shadows almost never.** Default separation = `border-border` hairline or `divide-y`. Shadows: `shadow-xs` buttons/inputs (shadcn default), `shadow-md` popovers & menus, `shadow-lg` dialogs, sheets and the landing product preview. Nothing else gets a shadow; no hover shadow lifts.

**When to use what**

| Content | Pattern |
|---|---|
| Homogeneous list (meetings, action items, segments) | **Plain list**: `divide-y border-y` or a bordered container `rounded-lg border bg-card divide-y`. No card per row. |
| A page region with a heading (Summary, Decisions) | **Divided section**: heading + content, separated by `border-t pt-6 mt-8`. No box. |
| Self-contained object that can be moved/acted on (upload panel, a dialog, the processing panel, a settings group with a save button) | **Card** (`Card` or `rounded-lg border bg-card`). |
| KPIs | **Stat strip** (§6.2), never 4 cards. |
| Wells (dropzone, transcript gutter, preview background) | `bg-surface-sunken` with `rounded-lg`, no shadow. |

Max nesting: one bordered container deep. Never a card inside a card.

---

## 6. Component patterns (Tailwind recipes)

Buttons: use shadcn `Button`. Primary = `variant="default"` (one per view), secondary = `variant="outline"`, tertiary = `variant="ghost"`, destructive confirm in AlertDialog = `variant="destructive"`. Prefer `hover:bg-primary/90` via className on large CTAs (the shadcn `/80` is fine in-app). Landing CTA: `size="lg" className="h-11 px-5 text-[0.9375rem]"`.

### 6.1 Page header
```tsx
<header className="flex flex-col gap-4 border-b pb-6 md:flex-row md:items-end md:justify-between">
  <div className="space-y-1">
    <h1 className="text-h1 font-semibold">Meetings</h1>
    <p className="text-small text-muted-foreground">128 meetings · 46 h transcribed</p>
  </div>
  <div className="flex items-center gap-2">{/* filters (outline) + primary action */}</div>
</header>
```
Page header actions on mobile: primary action goes full-width below the title (`w-full md:w-auto`). Don't repeat "New meeting" if the page is not about meetings.

### 6.2 Stat strip (KPIs)
One bordered strip, divided cells. Use real numbers only; when there's no data show "—" and a muted hint.
```tsx
<dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border md:grid-cols-4">
  <div className="bg-card px-4 py-4 md:px-5">
    <dt className="text-small text-muted-foreground">Meetings this month</dt>
    <dd className="mt-1 flex items-baseline gap-2">
      <span className="text-h2 font-semibold tabular-nums">24</span>
      <span className="text-caption text-success-fg">+6 vs last month</span>
    </dd>
  </div>
  …
</dl>
```
Deltas: `text-success-fg` / `text-danger-fg` with an arrow glyph (↑ ↓), only when a comparison period exists.

### 6.3 Meeting list row
Container: `rounded-lg border bg-card divide-y`. Row is a single link:
```tsx
<Link className="group grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-4 py-3
                 hover:bg-accent focus-ring md:grid-cols-[minmax(0,1fr)_120px_96px_140px_auto]">
  <div className="min-w-0">
    <p className="truncate text-h4 font-medium">Q3 pricing review with Azercell</p>
    <p className="truncate text-small text-muted-foreground md:hidden">Nov 18 · 42:10 · AZ</p>
  </div>
  <span className="hidden text-small text-muted-foreground md:block">Nov 18, 2026</span>
  <span className="timestamp hidden md:block">42:10</span>
  <span className="hidden text-caption md:block"><LanguageTag code="az" /></span>
  <StatusBadge status="COMPLETED" />
</Link>
```
Optional leading 40×24 mini-`Waveform` (bars 16, seed = meeting id, height 24) at `md+` only. Processing rows show a 2px progress line at the row's bottom (`absolute inset-x-0 bottom-0 h-0.5 bg-info` scaled by `scaleX`). Language tag: `rounded-sm border px-1.5 font-mono text-[11px] uppercase text-muted-foreground`.

### 6.4 Status badge
```tsx
<span className="inline-flex h-6 items-center gap-1.5 rounded-md bg-info-subtle px-2 text-caption font-medium text-info-fg">
  <span className="size-1.5 rounded-full bg-info motion-safe:animate-pulse" aria-hidden /> Transcribing · 42%
</span>
```
Map: `{ success, info, warning, danger, neutral }` × `bg-X-subtle text-X-fg` + dot `bg-X`. Put `role="status"` only on a live-updating badge (detail page), not on every list row.

### 6.5 Processing stepper (meeting detail, while not COMPLETED)
A Card, `p-5 space-y-5`. Header: "Processing your meeting" (`text-h3`) + overall % (`timestamp text-small`) + ETA if known. Below: horizontal 4-step track on `md+`, vertical list on mobile.
- Step: number/state icon (`size-5`: done = `CircleCheck text-success`, current = 16px ring spinner `border-2 border-info border-t-transparent rounded-full motion-safe:animate-spin`, pending = `Circle text-subtle-foreground`) + label `text-small font-medium` (pending: `text-muted-foreground`).
- Connector: `h-px flex-1 bg-border`, done segments `bg-success`.
- Current step shows a real progress bar under the label: `Progress` with `className="h-1 bg-muted [&>div]:bg-info"` and value from the job. If the stage reports no %, use an indeterminate bar: `relative h-1 overflow-hidden rounded-full bg-muted` with child `absolute inset-y-0 w-2/5 rounded-full bg-info animate-indeterminate motion-reduce:hidden` (reduced motion: show the static label "Working…" only).
- A `Waveform animated seed={id} height={32}` sits above the steps while TRANSCRIBING. That's the one decorative motion we allow in the app.
- Wrap in `aria-live="polite"`; the progress bar has `aria-label="Transcribing"` + `aria-valuenow`. Announce stage changes, not every %.
- FAILED replaces the stepper with the error state (§6.7) + "Try again" and the failing stage named.

### 6.6 Empty state
No illustration. Left-aligned inside the content area, or centered in a bordered region for in-panel empties.
```tsx
<div className="flex flex-col items-start gap-3 rounded-lg border border-dashed px-6 py-10 md:items-center md:text-center">
  <AudioLines className="size-5 text-subtle-foreground" aria-hidden />
  <div className="space-y-1">
    <p className="text-h4 font-medium">No meetings yet</p>
    <p className="max-w-sm text-small text-muted-foreground">Upload a recording and Speaklyt will transcribe it and pull out decisions and action items.</p>
  </div>
  <Button>Upload a meeting</Button>
</div>
```
One line of help, one action. Filtered-empty: "No meetings match these filters" + "Clear filters" (ghost).

### 6.7 Error state
Inline (section level): `rounded-lg border border-danger/30 bg-danger-subtle px-4 py-3 text-small text-danger-fg flex gap-3` with `CircleAlert size-4 mt-0.5`, a plain-language sentence, a technical detail toggle (`<details>` in `font-mono text-caption`) and a retry `Button variant="outline" size="sm"`. Page-level (404/500): text only, `text-h1` + one sentence + "Back to meetings". Never show stack traces by default.

### 6.8 Loading skeletons
Mirror the final layout exactly (same row heights) so nothing jumps. Use shadcn `Skeleton` (`animate-pulse bg-muted`). Lines: `h-3.5 rounded-sm`, titles `h-4 w-2/5`. Meeting list: 6 skeleton rows inside the real bordered container. Show skeletons only after 150 ms (avoid flash); spinners only inside buttons (`Loader2 size-4 animate-spin`, keep button width).

### 6.9 Transcript view
```
[00:14:32]  ● Leyla Məmmədova
 gutter     Biz qiymət modelini yanvara qədər dəyişməliyik…
```
- Container: `divide-y divide-border/60`. Segment row: `group grid grid-cols-[64px_minmax(0,1fr)] gap-x-4 px-4 py-3 md:grid-cols-[88px_minmax(0,1fr)]`.
- Gutter: a `button` with the timestamp (`timestamp hover:text-primary focus-ring`) that seeks the player; `aria-label="Play from 14:32"`. Gutter background: on lg, the whole gutter column is `bg-surface-sunken/60`.
- Speaker line: `text-small font-medium` + 8px speaker dot coloured by speaker index (chart-1..5). Consecutive segments by the same speaker hide the name.
- Text: `text-body leading-7 text-foreground`, `lang` attribute set to the transcript language (`lang="az"`) for correct hyphenation/screen readers.
- **Active segment** (currently playing): `bg-brand-subtle/60` + `shadow-[inset_2px_0_0_var(--primary)]`; auto-scroll into view only if the user hasn't scrolled manually within 4s ("Follow playback" toggle re-enables it).
- **Search**: sticky search field at the top of the transcript (`InputGroup` with `Search` icon, count "3 of 12", up/down buttons, `Enter`/`Shift+Enter`). Matches wrapped in `<mark>` (styled globally); current match `<mark data-active="true">`. Non-matching segments are *not* hidden.
- Low-confidence words (if provided): `underline decoration-dotted decoration-subtle-foreground underline-offset-4`.
- Player bar (above transcript, sticky): play button `icon` size, `Waveform` with `onSeek`, `progress`, `valueText="02:14 of 41:30"`, current/total `timestamp`, speed menu (1×, 1.25×, 1.5×, 2×).

### 6.10 AI insights: facts vs suggestions (product requirement)
Two visually distinct languages. A user must tell them apart without reading the label.

**Explicit fact with evidence** (summary points, decisions, extracted action items, objections, sales signals):
```tsx
<li className="space-y-2">
  <p className="text-body">Pricing changes are postponed until January.</p>
  <figure className="border-l-2 border-evidence pl-3">
    <blockquote lang="az" className="text-small italic text-muted-foreground">
      “Qiymət dəyişikliyini yanvara qədər təxirə salırıq.”
    </blockquote>
    <figcaption className="mt-1 flex items-center gap-2 text-caption text-muted-foreground">
      <span>Leyla M.</span>
      <button className="timestamp text-primary hover:underline focus-ring">14:32</button>
    </figcaption>
  </figure>
</li>
```
Facts are plain text in `foreground` with a **green evidence rule** + quote + clickable timestamp that seeks the transcript and highlights the segment. Multiple quotes: show the first, "+2 more" disclosure. A fact without evidence must not be presented as a fact.

**AI suggestion** (recommended next steps, follow-up email draft, coaching tips, risks inferred):
```tsx
<div className="rounded-lg border border-dashed border-suggestion/50 bg-suggestion-subtle/60 p-3">
  <p className="mb-1.5 inline-flex items-center gap-1.5 text-caption font-medium text-suggestion-fg">
    <Lightbulb className="size-3.5" aria-hidden /> Suggestion
  </p>
  <p className="text-small text-foreground">Send the revised pricing deck before the 28th so finance can review it.</p>
</div>
```
Suggestions: **dashed ochre border, tinted background, "Suggestion" label, no quote, no timestamp**. Group them under their own heading "Suggestions" / "Təkliflər" placed after the factual sections. Never mix a suggestion into a facts list. Optional "Based on 3 moments" link may reference timestamps, but the treatment stays dashed.

Insights panel order: Summary → Decisions → Action items → Key moments/Topics → Sentiment → Sales insights (if enabled) → Suggestions. Each section is a divided section (`border-t pt-5`) with `text-h4 font-semibold` heading + count in `timestamp`. Add a footnote at panel bottom: "Generated on your server by {model}. Check important details against the transcript." in `text-caption text-muted-foreground`.

### 6.11 Action item row
```tsx
<li className="group flex items-start gap-3 px-4 py-3 hover:bg-accent">
  <Checkbox className="mt-0.5" aria-label="Mark done: Send revised pricing deck" />
  <div className="min-w-0 flex-1">
    <p className="text-body data-[done=true]:text-muted-foreground data-[done=true]:line-through">Send revised pricing deck</p>
    <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-small text-muted-foreground">
      <span>Leyla M.</span><span className="text-danger-fg">Due Nov 20</span>
      <Link className="hover:text-foreground">Q3 pricing review</Link>
      <button className="timestamp text-primary">14:32</button>
    </p>
  </div>
  {/* status menu (ghost icon-sm) appears on hover/focus-within at md+, always visible on touch */}
</li>
```
Checkbox toggle is optimistic; completed items animate to `line-through` (150ms) and move to "Done" group only on next load (don't reorder under the cursor). Tap target: whole checkbox cell min 44×44 on mobile (`p-3 -m-3`).

### 6.12 Upload dropzone
`rounded-xl border-2 border-dashed border-border-strong bg-surface-sunken px-6 py-12 text-center transition-colors` → drag-over: `border-primary bg-brand-subtle/50`. Content: `Upload size-5 text-muted-foreground`, "Drop an audio or video file, or **browse**" (browse = `text-primary underline-offset-4 hover:underline` button), help line "MP3, M4A, WAV, MP4, WEBM · up to 2 GB · 4 h max". The whole zone is a `<label>` for a hidden `<input type="file">`, keyboard-focusable with `focus-within:ring-2 ring-ring`.
After selecting: replace the zone with a file row (Card): file name `text-h4 truncate`, size + duration `timestamp`, a static `Waveform` (seed = filename) height 32, `Progress` `h-1` with % and "2.1 of 48 MB" `timestamp`, Cancel (ghost). Then the form fields: title (prefilled from filename), meeting language (`Select`: Auto-detect, Azərbaycan, English, Türkçe, Русский), participants count (optional). Submit = "Start processing".

### 6.13 Tabs
App: shadcn `Tabs` with `variant="line"` for page-level sections (meeting detail mobile, settings): `TabsList className="w-full justify-start gap-4 border-b px-0"`. Default (segmented) variant only for small toggles (chart period 7d/30d/90d). Tab content transition: fade 120ms (`data-[state=active]:animate-in fade-in-0`), no slide.

### 6.14 Forms
- Stack: `space-y-5`; field: `space-y-1.5`. `Label` `text-small font-medium`; help text below input `text-caption text-muted-foreground`; error replaces help text: `text-caption text-destructive` with `aria-invalid` on the input and `aria-describedby` pointing to the message (react-hook-form + zod).
- Inputs `h-9` in app forms (shadcn default ok), `h-10` on auth pages. Required: no asterisks; mark optional fields "(optional)".
- Validate on blur, re-validate on change after first error. Submit button shows spinner + keeps its label ("Saving…").
- Settings: each group is a Card with title + description left (`md:grid md:grid-cols-[240px_1fr] gap-8`), fields right, Save in CardFooter right-aligned.

### 6.15 Charts (Recharts)
Use only on Analytics and (optionally) a single trend on Overview. Each chart answers one question in its title ("Meeting hours per week"). Rules:
- Wrap in a plain divided section or a `rounded-lg border bg-card p-5`. Height 240px (`md:h-64`), mobile 200px.
- **Bar** for discrete counts per period/category (meetings per week, action items by owner). **Area** (single series, `fillOpacity 0.12`, stroke 1.5) for continuous trends over time (hours transcribed). **Horizontal stacked bar (100%)** for sentiment distribution. No pies/donuts, no 3D, no dual axes, no radar.
- Colours: `fill="var(--chart-1)"`, etc. Bars `radius={[3,3,0,0]}`, `maxBarSize={28}`.
- `CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="0"`; axes `tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}`; Y axis width 32, ≤ 4 ticks.
- Tooltip: custom content `rounded-md border bg-popover px-3 py-2 text-small shadow-md` with label in `text-caption text-muted-foreground` and values `tabular-nums`; cursor `{ fill: "var(--muted)" }` for bars, `{ stroke: "var(--border-strong)" }` for area.
- `isAnimationActive={!prefersReducedMotion}`; animation 400ms ease-out once.
- Empty data: show the empty state text inside the chart frame, not an empty grid. Never generate placeholder numbers.

### 6.16 Toasts
`Toaster` is mounted in the root layout (bottom-right). Use for results of user actions only: "Meeting uploaded", "Action item completed — Undo", "Copied to clipboard". `toast.error` for failures with a short reason. Don't toast processing progress (that's on-page). Duration default 4s; with an Undo action 6s.

---

## 7. Brand components

- `Logo` (`@/components/brand/logo`): `variant="full" | "mark" | "wordmark"`, `size="sm" | "md" | "lg"`, `tone="brand" | "mono"`. Sidebar/mobile topbar: `size="sm"`; landing nav: `md`; footer & auth: `lg`. `LogoMark` for custom placements (`size` in px). The mark: a speech tile (rounded square with a squared bottom-left "tail") with three voice bars. Clear space ≥ ½ mark width. Never recolour outside tokens, never add effects.
- `Waveform` (`@/components/brand/waveform`): `bars`, `seed` | `data`, `height`, `gap`, `progress` (0–1), `animated`, `align`, `onSeek`, `label`, `valueText`. Deterministic (SSR-safe). Colours: `bg-waveform`, played `bg-waveform-played`; override via `barClassName` / `playedBarClassName` (e.g. on primary background: `barClassName="bg-primary-foreground/30" playedBarClassName="bg-primary-foreground"`). `generateWaveform(count, seed)` is exported if you need raw values.
- Favicon: `src/app/icon.svg`.

---

## 8. Landing page art direction

Overall: warm paper `bg-background`, sections separated by whitespace and the occasional `border-t`, **not** by alternating coloured bands (exception: the privacy section, see 8.6). Every section uses a different composition. Headlines `font-display text-display`, left-aligned unless stated. Copy max 2 sentences per paragraph.

**8.1 Nav**: `sticky top-0 z-40 h-16 border-b border-transparent bg-background/90 backdrop-blur-sm` → border becomes `border-border` after scroll (`data-scrolled`). Left: `Logo size="md"`. Centre (md+): Product, How it works, Languages, Privacy, FAQ: `text-small text-muted-foreground hover:text-foreground`. Right: language switch (`EN | AZ` text toggle), "Sign in" (ghost), "Get started" (primary, sm). Mobile: Logo + "Get started" + menu button → `Sheet` from top with large links (`text-h2`).

**8.2 Hero**: `pt-16 md:pt-24 pb-20`. Asymmetric two-row composition:
- Row 1 (`grid md:grid-cols-12`): headline spans `md:col-span-8`, `font-display text-display-xl`: "Turn every conversation into *clarity*." (one italic word, `italic text-primary`). Right column (`md:col-span-4 md:self-end`): 2-sentence subhead `text-body-lg text-muted-foreground` + CTA pair (primary "Upload your first meeting", ghost "See how it works →") + a trust line `text-caption text-muted-foreground`: "Runs on your servers · Azerbaijani, English, Turkish, Russian".
- Row 2: the **product preview** full container width, `mt-14 md:mt-20`. A frame `rounded-xl border bg-card shadow-lg overflow-hidden` built from real components (static data, not a screenshot):
  - Top strip `h-10 border-b bg-surface-sunken px-4 flex items-center gap-3`: meeting title "Q3 pricing review · Azercell" `text-small font-medium`, `StatusBadge COMPLETED`, `timestamp` "42:10" right.
  - Player row `px-5 py-4 border-b`: play button + `Waveform bars={120} seed="hero" height={44} progress={0.34}` + "14:32 / 42:10". Waveform bars to the left of progress are green: the signature visual.
  - Body `grid md:grid-cols-[1.35fr_1fr]`: left = 4 transcript segments (§6.9 style, one **active** segment with the brand inset rule, one `<mark>` match), mixing AZ and EN lines; right `border-l bg-background/50 p-5` = "Summary" with 2 facts and evidence quotes (§6.10), one "Decision", 2 action items with checkboxes (one checked), and one dashed **Suggestion** block.
  - Mobile: frame shows player + summary only (transcript hidden `hidden md:block`), so the composition stays readable at 375px.
  - Motion: on first view the played portion animates from 0 → 0.34 over 1.2s and the active segment highlight fades in; nothing loops. Static under reduced motion.
  - Optional depth: a second, smaller frame (the mobile action items list) overlapping bottom-right at `lg+` only (`absolute -bottom-8 right-8 w-72 rotate-0 shadow-lg`). No rotation, no perspective.

**8.3 How it works**: 3 steps in a single horizontal row with hairline separators (`grid md:grid-cols-3 md:divide-x border-y`), each: `timestamp` "01", `text-h3` title, one sentence, and a *tiny real artifact* (step 1: file row with progress; step 2: processing stepper fragment at "Transcribing 62%"; step 3: two action items). No icons-in-circles.

**8.4 Features**: varied layout, not a grid of identical cards:
1. *Feature spotlight* (2-col, text left 5/12, UI right 7/12): "Decisions you can trust": fact + evidence quote component at large size, timestamp link.
2. *Reverse spotlight* (UI left): "Action items that find their owner": action item list with owners and due dates.
3. *Compact list* (`grid sm:grid-cols-2 lg:grid-cols-3 gap-x-10 gap-y-8`, no borders/cards, just `text-h4` + `text-small` line, with a 16px lucide icon inline before the title): Search across every transcript · Sentiment over time · Sales signals & objections · Export to PDF · Speaker labels · Team workspaces.

**8.5 Languages showcase**: headline "Built for Azerbaijani. Fluent in four." Left: four language chips (`rounded-full border px-3 h-8`, active `bg-foreground text-background`), click switches the sample (Tabs semantics, `role="tablist"`). Right: a transcript excerpt in the chosen language in `font-display text-h2 font-normal leading-snug` (big, editorial), with a timestamp and speaker. Samples:
- az: "Müştərilərimiz əsasən çatdırılma müddətindən narazıdır. Gələn həftə İsmayılla birlikdə yeni qrafiki təsdiqləyək."
- en: "Most of the feedback is about delivery times. Let's confirm the new schedule with Ismayil next week."
- tr: "Geri bildirimlerin çoğu teslimat süreleriyle ilgili. Yeni takvimi gelecek hafta İsmail ile onaylayalım."
- ru: "Большинство отзывов касается сроков доставки. Давайте утвердим новый график с Исмаилом на следующей неделе."
Below: one line "Mixed-language meetings? Speaklyt handles code-switching between Azerbaijani and Russian or English." Default chip: az.

**8.6 Use cases**: a 4-row editorial table, not cards: `divide-y border-y`, each row `grid md:grid-cols-[200px_1fr_1fr] py-6`: role (`text-h4`) · problem sentence (`text-muted-foreground`) · what Speaklyt gives (`text-foreground`). Roles: Sales teams, Leadership, Project managers, Customer success.

**8.7 Privacy / local AI**: the one tonal band: `bg-foreground text-background` (dark charcoal in light mode; in dark mode use `bg-card`) full-bleed, `py-24`. Left: headline "Your meetings never leave your servers." in `font-display`. Right: a short spec list `divide-y divide-background/15` with mono labels: "Transcription: local Whisper models", "Analysis: local LLM", "Storage: your Postgres + object storage", "Telemetry: none". No lock icons, no shields.

**8.8 FAQ**: two-column on lg (`lg:grid-cols-[1fr_2fr]`): left the `text-display` headline + "Still have questions? Contact us"; right an accordion list (`divide-y border-y`, question `text-h4` button with `Plus` icon rotating 45° on open, answer `text-body text-muted-foreground max-w-[60ch]`). 6–8 questions.

**8.9 Final CTA + Footer**: CTA as a single line `text-display` "Make your next meeting the clearest one yet." + primary button, left-aligned, `border-t pt-24`. Footer `border-t py-12 text-small`: Logo lg + tagline left, 3 link columns, bottom row © + language switch. No newsletter box.

---

## 9. Motion

| Token | Value | Use |
|---|---|---|
| `--duration-instant` | 80ms | Hover colour, checkbox tick |
| `--duration-fast` | 140ms | Buttons, rows, tabs fade, tooltips |
| `--duration-base` | 200ms | Menus, popovers, accordion, sheet fade |
| `--duration-slow` | 320ms | Sheet/dialog slide, hero waveform progress fill (1.2s exception) |
| `ease-standard` | cubic-bezier(0.2,0,0,1) | Default |
| `ease-out-soft` | cubic-bezier(0.16,1,0.3,1) | Entrances |
| `ease-in-soft` | cubic-bezier(0.4,0,1,1) | Exits |

Tailwind: `transition-colors duration-150 ease-standard` etc. Animations: `animate-wave` (waveform breathing), `animate-indeterminate`, `skeleton-shimmer` (optional richer skeleton).

**Animate**: hover/focus colour, progress values, waveform playback & processing breathing, tab content fade, accordion height, skeletons, toast enter/exit, landing reveal (opacity 0→1 + y 8px→0, 400ms, once, only for section headings and the hero preview; using `motion`'s `whileInView` with `viewport={{ once: true }}`).
**Don't animate**: layout of lists on data change, numbers counting up, scroll-jacking, parallax, hover scale on cards, looping decorative motion on landing.
**Reduced motion**: global CSS kills animations/transitions; with `motion` use `useReducedMotion()` to render final state. Spinners become static icons + text. Never convey state *only* through motion.

---

## 10. Accessibility

- Contrast: text ≥ 4.5:1 (all `*-fg`, `foreground`, `muted-foreground` pass in both themes; verified). `subtle-foreground` is for icons/decoration only (≥ 3:1). Large display text ≥ 3:1.
- Focus: visible 2px `ring` outline with 2px offset on everything interactive (base style + shadcn rings). Never `outline-none` without a replacement; custom elements use the `focus-ring` utility.
- Hit targets: ≥ 44×44 on touch (mobile tab bar, checkboxes, timestamp buttons get padding); ≥ 32px desktop.
- Skip link "Skip to content" is in the root layout: **every page must render `<main id="main">`**.
- Landmarks: `nav aria-label="Main"` (sidebar), `aria-current="page"` on active nav, one `h1` per page.
- Progress: `Progress` with `aria-label` + value; processing panel `aria-live="polite"`; status badges have text, dots are `aria-hidden`.
- Waveform: decorative → no label (aria-hidden); player → `onSeek` slider with `aria-valuetext`.
- Keyboard: `⌘K`/`Ctrl K` command palette, `/` focuses transcript search, `Space` play/pause on detail page (not when typing), `J`/`L` ±10s, `Esc` closes dialogs. Document shortcuts in a `?` dialog.
- Language: `<html lang>` from next-intl; transcript blocks and quotes carry their own `lang`.
- Forms: labels always visible (no placeholder-only), errors linked via `aria-describedby`.

---

## 11. Voice & microcopy

Plain, specific, calm. Verbs on buttons. Sentence case. No "AI-powered magic", no exclamation marks, no "Oops". Say what happened and what to do next. Address the user as "you" (az: polite **siz**). Use "meeting"/"görüş", "action item"/"tapşırıq", "summary"/"xülasə", "transcript"/"transkript", "suggestion"/"təklif".

| Context | English | Azərbaycanca |
|---|---|---|
| Primary action | New meeting | Yeni görüş |
| Upload CTA | Upload a meeting | Görüş yükləyin |
| Empty list | No meetings yet. Upload a recording to get a transcript, summary and action items. | Hələ görüş yoxdur. Transkript, xülasə və tapşırıqlar üçün səs yazısı yükləyin. |
| Processing | Transcribing · 42%. You can leave this page, we'll keep going. | Transkripsiya edilir · 42%. Bu səhifədən çıxa bilərsiniz, proses davam edəcək. |
| Failed | We couldn't transcribe this file. The audio may be damaged. Try again or upload a different file. | Bu faylı transkripsiya edə bilmədik. Audio zədələnmiş ola bilər. Yenidən cəhd edin və ya başqa fayl yükləyin. |
| Suggestion label | Suggestion | Təklif |
| Evidence link | Jump to 14:32 | 14:32-yə keçin |
| Toast | Action item completed. Undo | Tapşırıq tamamlandı. Geri al |
| AI footnote | Generated on your server. Check important details against the transcript. | Serverinizdə yaradılıb. Vacib detalları transkriptlə yoxlayın. |
| Delete confirm | Delete this meeting? The recording, transcript and insights will be removed permanently. | Bu görüş silinsin? Səs yazısı, transkript və nəticələr həmişəlik silinəcək. |

Azerbaijani strings run ~15–25% longer: never fix button widths; test truncation with `az`. Dates/numbers via next-intl formatters (`az`: "18 noyabr 2026", decimal comma).

---

## 12. Dark mode

Tokens under `.dark` are complete (warm charcoal `#161412`, lighter green `#6FBE9A`). `ThemeProvider` (next-themes, `attribute="class"`, default light, system off) is in the root layout: a future toggle just calls `setTheme`. Rules: never use `bg-white`/`text-black`/raw hex; images/screens in the landing preview are live components so they theme automatically; the privacy band swaps to `bg-card` in dark (`dark:bg-card dark:text-foreground`). Shadows are deeper in dark but still rare; rely on `border`.

---

## 13. Design QA checklist

**Tokens & visual**
- [ ] No raw hex/rgb/oklch, `bg-white`, `text-black`, `zinc-*`, `gray-*`, `slate-*` in components (grep).
- [ ] Only one accent colour (`primary`) visible per screen besides status colours; no gradients, no backdrop blur except sticky nav/topbar.
- [ ] One primary button per view.
- [ ] No card inside a card; lists use `divide-y` rows, KPIs use the single stat strip.
- [ ] Shadows only on popovers, menus, dialogs, sheets, landing preview.
- [ ] Radii: inputs/buttons/badges `rounded-md`, cards `rounded-lg`, dialogs/preview `rounded-xl`; pills only where allowed.

**Typography**
- [ ] `font-display` only on landing/auth (and optional meeting title).
- [ ] Azerbaijani renders in the right fonts: check "Əli, şəkil, İsmayıl, ğ, ı" in the hero, body, mono. No fallback-font glyphs.
- [ ] Timestamps/durations use `timestamp`/`font-mono tabular-nums`.
- [ ] Prose ≤ 68ch; headings sentence case.

**Product semantics**
- [ ] Every meeting status and processing stage renders with the mapped colour + label (EN & AZ).
- [ ] Processing shows the real stage and real % (or indeterminate with label), never a fake timer.
- [ ] Every AI fact has an evidence quote with a working timestamp link; suggestions use the dashed "Suggestion" treatment and live in their own section.
- [ ] Charts use token colours, have a question-style title, handle empty data with text. No made-up numbers anywhere (landing preview data is clearly a sample meeting).

**States**
- [ ] Each data view has loading (layout-matched skeleton), empty (1 line + 1 action), error (plain message + retry).
- [ ] Buttons show pending state without changing width.

**Responsive**
- [ ] 375px: no horizontal scroll; bottom tab bar visible; content not hidden behind it; New button reachable.
- [ ] 768px and 1024px: sidebar appears at lg exactly; meeting detail switches between tabs and two panes.
- [ ] Landing hero preview readable at 375px (player + summary only).

**Motion & a11y**
- [ ] With `prefers-reduced-motion: reduce`: no looping/animated waveform, no reveal motion, spinners static.
- [ ] Keyboard-only: every action reachable, focus ring visible, skip link works (`<main id="main">` present), dialogs trap focus and return it.
- [ ] Contrast spot check in light and dark (status badges, muted text, text on highlight).
- [ ] Touch targets ≥ 44px on mobile; `aria-current` on active nav; progress elements have labels and values.
- [ ] `html[lang]` matches UI locale; transcript/quote blocks have `lang` of their language.

**Dark mode**
- [ ] Toggle `.dark` on `<html>` in devtools: every screen readable, no white flashes, borders visible, charts legible.
