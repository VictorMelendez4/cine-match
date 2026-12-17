---
name: Tanda MX
description: Consola de Sala Nocturna — unboxed warm espresso-obsidian and tungsten-amber group cinema recommender for living-room movie night in Mexico.
colors:
  tungsten-amber: "#e89b3c"
  tungsten-amber-hover: "#f2ae52"
  amber-ink: "#1a1208"
  terracotta-veto: "#e06352"
  espresso-ground: "#13100e"
  espresso-surface: "#1a1512"
  espresso-elevated: "#26201b"
  hairline-warm: "#312822"
  hairline-strong: "#4a3d34"
  warm-bone: "#f5efe6"
  sand-secondary: "#b9aa99"
  taupe-muted: "#9b8c7d"
typography:
  display:
    fontFamily: "Newsreader, Georgia, Times New Roman, serif"
    fontSize: "1.625rem"
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: "-0.02em"
  headline:
    fontFamily: "Newsreader, Georgia, Times New Roman, serif"
    fontSize: "1.25rem"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.015em"
  title:
    fontFamily: "Newsreader, Georgia, Times New Roman, serif"
    fontSize: "1.25rem"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.02em"
  body:
    fontFamily: "IBM Plex Sans, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.625
    letterSpacing: "normal"
  label:
    fontFamily: "IBM Plex Sans, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "normal"
  code:
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "0.08em"
rounded:
  sm: "6px"
  md: "8px"
  lg: "12px"
  pill: "9999px"
spacing:
  xs: "6px"
  sm: "12px"
  md: "16px"
  lg: "20px"
  xl: "24px"
components:
  button-primary:
    backgroundColor: "{colors.tungsten-amber}"
    textColor: "{colors.amber-ink}"
    rounded: "{rounded.lg}"
    padding: "10px 20px"
  button-primary-hover:
    backgroundColor: "{colors.tungsten-amber-hover}"
  button-secondary:
    backgroundColor: "{colors.espresso-surface}"
    textColor: "{colors.warm-bone}"
    rounded: "{rounded.md}"
    padding: "6px 12px"
  input-open:
    backgroundColor: "transparent"
    textColor: "{colors.warm-bone}"
    borderBottom: "1px solid {colors.hairline-warm}"
    padding: "6px 0"
  surface-band:
    backgroundColor: "{colors.espresso-surface}"
    textColor: "{colors.warm-bone}"
    padding: "20px"
---

# Design System: Tanda MX

## Overview

**Creative North Star: "Consola de Sala Nocturna"**

Tanda MX is built for 2 to 5 people sitting on a living-room couch in dim evening light, passing one phone or laptop around to settle *"¿qué vemos hoy?"* across Mexico's streaming catalogs. *"Tanda"* evokes both a cinema showtime and taking turns (*"por tandas"*). Rather than borrowing the cool slate-blue solo diary aesthetic of Letterboxd—or wrapping every control group in nested bordered boxes—the interface behaves like an unboxed, hairline-anchored dark espresso cinema console illuminated by tungsten amber.

Hierarchy is established directly on the `#13100e` ground through crisp `1px` warm hairlines (`#312822`), open typographic rhythm, and restrained flat tonal bands (`#1a1512`), reserving saturated color strictly for active decisions, group consensus ranks, and explicit genre vetoes.

**Key Characteristics:**
- Warm espresso-obsidian canvas (`#13100e` ground, `#1a1512` subtle tonal band, `#26201b` active interactive surface) tuned for low-light living rooms.
- Unboxed, zero-nested-card architecture: no cards inside cards, no boxed tab rails around boxed tabs, and no bordered outer wrappers around poster tiles or result rows.
- Single tungsten-amber accent (`#e89b3c`) paired with warm bone text (`#f5efe6`) and terracotta (`#e06352`) reserved exclusively for vetoes and validation/error alerts.
- Editorial typography pairing `Newsreader` serif (titles, wordmark, rank numerals `01`–`05`, consensus scores) with `IBM Plex Sans` (`tabular-nums` for runtimes, years, and counts).
- Official `128×128` local PNG platform app icons (`/platforms/*.png`) instead of generic colored dots or approximated SVG clones.
- Zero Letterboxd DNA: bespoke geometric split-aperture viewfinder `BrandMark` (`#e89b3c` and `#f5efe6` corner brackets centering a `5×5` amber square on `#1c1714` ground), zero circles, zero three-dot motifs, zero cool slate `#14181C`, and zero `#00E054` green.

## Colors

A restrained warm dark palette anchored on espresso neutrals with one saturated amber accent and one semantic terracotta veto/error signal.

### Primary
- **Tungsten Amber** (`#e89b3c` / `--sala-amber`): Primary decision CTA (`Ver Top 5`), active tab underline, selected poster ring, `#01` rank, match rail fill, and individual match percentages.
- **Tungsten Amber Hover** (`#f2ae52`): Hover state for ready primary action buttons.
- **Amber Ink** (`#1a1208`): High-contrast dark ink set inside solid amber badges, checkmarks, and the primary CTA.

### Neutral
- **Espresso Ground** (`#13100e` / `--sala-ground`): Primary viewport canvas, open participant workspace, `#02`–`#05` result rows, and sticky header/footer backdrop.
- **Espresso Surface** (`#1a1512` / `--sala-surface`): Subtle flat tonal band for the `#01` featured result row, flat search bar, and empty `2:3` poster slots.
- **Espresso Elevated** (`#26201b` / `--sala-elevated`): Active platform switches, active filter chips, and borderless match rail track.
- **Hairline Warm** (`#312822` / `--sala-hairline`): Primary `1px` structural dividers (`border-b`, `divide-y`), tab-strip baseline, and open input bottom border.
- **Hairline Strong** (`#4a3d34` / `--sala-hairline-strong`): Active control borders, dashed empty-slot outlines, and interactive hover borders.
- **Warm Bone** (`#f5efe6` / `--sala-ink`): Primary headings, body titles, active controls, and poster titles.
- **Sand Secondary** (`#b9aa99` / `--sala-ink-secondary`): Supporting descriptions, explanations, and inactive tab labels.
- **Taupe Muted** (`#9b8c7d` / `--sala-ink-muted`): Secondary metadata, years, inactive platform text, and rank numerals `02`–`05`.

### Named Rules
**The One-Accent Console Rule.** Only Tungsten Amber (`#e89b3c`) signals primary actions, selection, and positive consensus; Terracotta Veto (`#e06352`) appears strictly for avoided genres, remove-hover states, and validation alerts.
**The Warm-Dark Ground Rule.** Every dark surface carries a warm espresso undertone—never cool slate or blue-gray.
**The Zero-Nested-Card Rule.** Never place a bordered or elevated card inside another bordered or elevated container. Groupings use `1px` `#312822` hairlines, open grid spacing, and at most one flat tonal band (`#1a1512`).

## Typography

**Editorial Display & Rank Font:** `Newsreader` (serif con tamaño óptico, pesos `500`, `600`, `700`)
**UI, Controls & Tabular Data Font:** `IBM Plex Sans` (`font-variant-numeric: tabular-nums`)
**Code & Room Tokens Font:** Monospace del sistema (`ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`) reservado únicamente para códigos de sala y URLs compartibles.

**Character:** `Newsreader` aporta carácter de revista cinematográfica y programa de sala en títulos, numerales `01`–`05`, porcentajes de consenso y el nombre **Tanda**, mientras `IBM Plex Sans` mantiene metadatos, filtros y explicaciones legibles sin recurrir a fuentes genéricas ni a `JetBrains Mono` como disfraz decorativo.

### Hierarchy
- **Monumental Rank** (`600`, `1.875rem` mobile / `3rem` desktop, `line-height: 1`, `-0.02em`): `Newsreader` tabular (`01`–`05`) anchoring each Top 5 result row.
- **Display** (`600`, `1.5rem`–`1.75rem`, `line-height: 1.15`, `-0.02em`): `Newsreader` view headings (`Top 5 para el grupo`).
- **Headline** (`600`, `1.125rem`–`1.625rem`, `line-height: 1.25`, `-0.015em`): `Newsreader` result titles and editable participant name input.
- **Title** (`600`, `1.25rem`, `line-height: 1.25`, `-0.02em`): `Newsreader` brand wordmark (`Tanda`).
- **Body** (`400`, `0.75rem`, `line-height: 1.625`): `IBM Plex Sans` synopses (capped around `68ch`) and per-person explanations.
- **Label / Readout** (`500`–`600`, `0.6875rem`–`0.75rem`, `line-height: 1.2`): `IBM Plex Sans` with `tabular-nums` for `MX`, percentages, years, and counts (`1 de 3 elegidos`).

### Named Rules
**The Mono-For-Real-Codes-Only Rule.** Monospace is strictly forbidden as decorative UI styling for stats, years, buttons, or rankings—use `IBM Plex Sans` + `tabular-nums` or `Newsreader`, and reserve monospace exclusively for ephemeral room codes (`A4K9P2`) and share links.

## Layout

Content spans a widescreen container (`w-full max-w-[1680px]`) with `16px` mobile (`px-4`), `24px` tablet (`px-6`), `40px` desktop (`lg:px-10`), and `48px` wide (`xl:px-12`) horizontal gutters, framed by solid opaque sticky top (`header`) and bottom (`footer` in session mode) console bands (`bg-[#13100e]`, zero `backdrop-blur`).

- **Session Mode:** Opens with the full-width `PlatformSelector` row (`netflix`, `prime`, `max`, `disney`, `apple_tv`) directly under `<header>`, then splits at `lg:` into a two-zone workspace (`grid-cols-1 lg:grid-cols-[320px_minmax(0,1fr)] xl:grid-cols-[360px_minmax(0,1fr)] lg:gap-8 xl:gap-10`):
  1. **Left Sticky Rail (`<aside>`):** Sticky below `<header>` (`lg:sticky lg:top-[61px] lg:max-h-[calc(100vh-185px)] lg:overflow-y-auto lg:border-r lg:border-[#312822] lg:pr-8 xl:pr-10`). Holds `ParticipantTabs` (wrapping horizontal tabs on `< lg`, vertical left-hairline channel list on `lg:` with inline `+ Persona`), validation alert, and `ParticipantWorkspace` (full-width bottom-bordered name `<input>`, `Quitar persona`, 3-column `Tus favoritos` poster bays, and open `Filtros opcionales` disclosure).
  2. **Right Main Catalog (`TitleSearch`):** Unboxed inline underline media-type tabs (`Todo`, `Películas`, `Series`) beside a flat search input, above a widescreen unboxed poster grid (`2` columns on mobile, `3` on `sm`, `4` on `md`/`lg`, `5` on `xl`, `6` on `2xl`) fetching up to `30` titles per query.
- **Results Mode:** Replaces interactive platform toggles with an inline typographic metadata strip above the `Top5Results` grid (`<ol class="grid grid-cols-1 border-b border-[#312822] xl:grid-cols-2 xl:gap-x-10">`):
  - **Rank `#01`:** Spans full width (`xl:col-span-2 bg-[#1a1512]`) and splits at `lg:` into two horizontal columns (`lg:grid-cols-[minmax(0,1.25fr)_minmax(320px,0.9fr)]`), placing poster, monumental `01`, metadata, synopsis, and MX platforms on the left and the group score + per-person affinity breakdown (`lg:border-l lg:border-[#312822] lg:pl-8`) on the right.
  - **Ranks `#02`–`#05`:** Flow into a 2-column grid at `xl:` (`border-t border-[#312822]`) with zero nested cards.
  - **Mobile (`< 640px`):** Two-row layout per item—(1) top header row pairing `w-20 shrink-0` `<Poster>` on the left with aligned rank + score baseline, title, and metadata on the right; (2) full-width body below holding the `3px` progress rail, synopsis, inline platform list, and 1-column per-person explanations.

## Elevation & Depth

Depth is achieved purely through **flat tonal steps and `1px` warm hairlines** (`#312822`, `#4a3d34`), with **zero drop shadows** on resting surfaces or buttons and **zero nested cards**.

### Named Rules
**The No-Ghost-Shadow Rule.** Elevation is declared once via `1px` hairlines or flat value steps—never stack soft shadows or colored zero-offset glow halos onto containers.

## Shapes

- **Featured Result Band (`#01`) & Search Input:** Flat `8px` (`rounded-lg`) or hairline-bounded open bands with zero outer card nesting.
- **Buttons, Platform Switches, & Poster Frames:** `8px` (`rounded-lg`) for posters and action buttons; `6px` (`rounded-md`) for compact numbered tab badges.
- **Indicators:** Full `9999px` (`rounded-full`) reserved strictly for streaming platform dots, circular poster remove buttons (`>= 28px` touch target), check badges, and borderless `3px` match rails.

## Components

Controls share one tactile vocabulary across both views: clean hairlines, `150ms` `transition-colors` state shifts, `>= 28px` touch targets, and themed `2px solid #e89b3c` `:focus-visible` outlines.

### Buttons
- **Primary (`Ver Top 5` ready):** Solid `#e89b3c` background, `#1a1208` bold text, `10px 20px` padding, `8px`–`12px` radius; shifts to `#f2ae52` on hover.
- **Secondary / Inline Action:** Transparent or `#1a1512` surface, `#f5efe6` text, `1px solid #312822` (or `#4a3d34`), shifting to `#26201b` or `#e89b3c/60` border on hover.

### Platform Switches & Filter Chips
- **Active:** `#26201b` background with `#4a3d34` border and `#f5efe6` semibold text; platform indicator dot at `100%` opacity.
- **Inactive:** Transparent or `#1a1512` surface with `#312822` hairline and `#9b8c7d` text; dot dimmed to `35%` opacity.
- **Avoided Genre Veto:** `rgba(224, 99, 82, 0.12)` background, `#e06352` text with `line-through`, `1px solid rgba(224, 99, 82, 0.7)`.

### Inputs / Fields
- **Participant Name Input:** Open bottom-bordered field (`bg-transparent border-b border-[#312822] focus:border-[#e89b3c]`), `caret-color: #e89b3c`.
- **Title Search Input:** Single flat `#1a1512` surface (or open bottom-bordered bar) with `maxLength={100}` and zero inner nested pill containers.

### Navigation (`ParticipantTabs`)
- **Container:** Open hairline-anchored `role="tablist"` (`border-b border-[#312822]`) wrapping cleanly on `390px` viewports so all 2–5 participants and `+ Persona` remain visible without clipping.
- **Active Tab:** Open tab button with `border-b-2 border-[#e89b3c]` and solid amber numbered badge (`20px × 20px`).

### Editorial Poster Tile (`TitleSearch`)
- **Unboxed Tile:** Zero outer card padding or outer card border. Poster art fills tile width (`rounded-lg overflow-hidden`); selected state applies `ring-2 ring-[#e89b3c] ring-offset-2 ring-offset-[#13100e]` + corner check badge **only around the `<Poster>` frame**, with title + year sitting directly on `#13100e` below (`mt-2`).

### Signature Component: Unboxed Top 5 Consensus Row (`Top5Results`)
Each `<li>` inside `<ol class="grid ...">` pairs a `2:3` poster (`rounded-lg`), monumental `Newsreader` rank (`01`–`05`), `group_score%` + `Mín. X%` fairness readout, official platform PNG icons (`/platforms/*.png`), and responsive 1-column mobile / 2-column desktop per-person explanations without SaaS progress bars.

## Reglas Anti-Patrones de IA (Obligatorio)

Cualquier cambio futuro en la interfaz debe respetar estas reglas derivadas de patrones confirmados de UI generada por IA ("AI slop"):

1. **Tipografía sin defaults de IA:** Prohibido usar `Inter`, `Roboto`, `Space Grotesk`, `Albert Sans`, `Plus Jakarta Sans`, texto con acento en una sola palabra en cursiva de otro color dentro de un titular, o `JetBrains Mono` como disfraz visual para porcentajes/años/etiquetas. Usar `Newsreader` + `IBM Plex Sans` (`tabular-nums`).
2. **Sin tarjetas anidadas ni rejillas SaaS de 3 columnas:** Prohibido encerrar contenedores dentro de tarjetas con borde/elevación, construir filas simétricas de 3 cajas con ícono + título + 2 líneas, o usar mockups falsos de ventana macOS.
3. **Sin glassmorphism ni halos ni gradientes neón:** Prohibido usar `backdrop-blur` con fondos semitransparentes, gradientes púrpura/cian/índigo, sombras difusas de contorno o barras laterales gruesas de acento de color en tarjetas. Las barras superiores e inferiores usan fondo sólido `#13100e` y divisiones `1px` `#312822`.
4. **Sin métricas o widgets SaaS decorativos:** Prohibido agregar barras de progreso de porcentaje en filas editoriales, anillos de progreso, sparklines, héroes centrados con pill `BETA` encima o botones apilados genéricos.
5. **Radios sobrios e íconos oficiales reales:** Evitar `rounded-xl`/`rounded-full` monótonos como uniforme para botones o chips (usar `rounded`/`rounded-md` en controles). Las plataformas de streaming deben usar sus íconos oficiales en PNG de alta calidad (`/platforms/*.png`), nunca puntitos circulares ni SVG improvisados "que se parezcan".
6. **Copy directo y movimiento funcional:** Prohibido texto relleno tipo *"Potencia tu experiencia"* y animaciones lentas (`>300ms`) aplicadas por defecto a todo bloque. Mantener copy concreto del producto y transiciones funcionales rápidas (`<=200ms`).

## Do's and Don'ts

### Do:
- **Do** keep `ParticipantTabs`, `ParticipantWorkspace`, `TitleSearch`, and `Top5Results` unboxed and anchored by `1px` `#312822` hairlines.
- **Do** wrap interactive chip rows (`PlatformSelector`, `ParticipantTabs`) on `390px` mobile screens and use the two-row header + body layout in `Top5Results` so metadata and genres never crush into narrow columns.
- **Do** keep `IBM Plex Sans` (`tabular-nums`) for metadata/counts and `Newsreader` for titles, editorial numerals, and scores.
- **Do** keep official `/platforms/*.png` app icons and preserve keyboard `:focus-visible` outlines and at least `28px` touch targets.

### Don't:
- **Don't** reintroduce nested cards ("cards inside cards"), boxed tab rails, SaaS meter bars, `backdrop-blur` glass bars, or bordered result cards.
- **Don't** reintroduce Letterboxd colors (`#14181C`, `#1C2228`, `#2C3440`, `#00E054`, `#00C030`, `#FF8000`, `#40BCF4`) or the 3-dot mark anywhere.
- **Don't** place kickers or eyebrows above headings, emoji icons in UI chrome, gradient text, or decorative shadows on flat containers.
- **Don't** display non-functional interactive toggles on the results screen or expose destructive reset actions (`Ejemplo`) inside the results header.
