---
version: 2
slug: "frontend-src-app-tsx"
primary_target: "frontend/src/App.tsx"
related_targets: ["frontend/index.html","frontend/src/index.css","frontend/src/hooks/useGroupSession.ts","frontend/src/utils/urlSafety.ts","frontend/src/components/BrandMark.tsx","frontend/src/components/PlatformSelector.tsx","frontend/src/components/ParticipantTabs.tsx","frontend/src/components/ParticipantWorkspace.tsx","frontend/src/components/Poster.tsx","frontend/src/components/TitleSearch.tsx","frontend/src/components/Top5Results.tsx"]
---

# Surface Brief: Tanda MX Session & Top 5

- **Mode:** Operate
- **Scope:** Group session builder (`App.tsx`, `useGroupSession.ts`, `BrandMark.tsx`, `PlatformSelector.tsx`, `ParticipantTabs.tsx`, `ParticipantWorkspace.tsx`, `TitleSearch.tsx`, `Poster.tsx`) and Top 5 verdict (`Top5Results.tsx`).
- **Audience & Scene:** 2–5 people in Mexico on a living-room couch in dim evening light passing a phone or laptop around to settle what to watch in under 2 minutes.

## Direction contract

- **THESIS:** An unboxed, hairline-anchored warm living-room cinema console for rapid group consensus, refusing Letterboxd's cool slate-blue solo cinephile diary (`#14181C` + `#00E054` + 3-dot mark) and avoiding nested cards.
- **OWN-WORLD:** Warm espresso-obsidian ground (`#13100E`), subtle flat surface band (`#1A1512`), active control surface (`#26201B`), `1px` warm hairlines (`#312822`), warm bone ink (`#F5EFE6`), single tungsten-amber accent (`#E89B3C`), terracotta veto signal (`#E06352`), bespoke split-aperture viewfinder `BrandMark`, `Albert Sans` UI + `JetBrains Mono` readouts.
- **STORY:** Each person claims a numbered hairline-anchored tab, picks 2–3 posters with unmistakable frame-only ring contrast, optionally expands open runtime/genre-avoidance filters, and trusts a fairness-balanced Top 5.
- **FIRST VIEWPORT:** Sticky console bar with split-aperture `BrandMark` and `Tanda` `MX` wordmark, unboxed MX streaming platform switches, hairline-anchored numbered participant tabs (1–5), open `ParticipantWorkspace` (`grid-cols-1 lg:grid-cols-[1fr_auto]`) with bottom-bordered name input and 3 direct `2:3` poster slots, unboxed editorial poster picker grid, and sticky amber decision footer.
- **FORM:** Unboxed `Consola de Sala Nocturna` with zero nested cards, frame-only amber selection rings on `<Poster>`, hairline-divided `Top5Results` (`#01` subtle `#1A1512` band, shared horizontal padding across `#01`–`#05`, two-row `< 640px` mobile header + body layout, borderless `3px` match rail, inline platform dots), and stateless client/API security hardening (`isSafePosterUrl`, `referrerPolicy="no-referrer"`, `AbortController` search cancellation, production CSP).
- **FINISH:** Unreviewed and undocumented is unfinished; this build ends with `1280px` desktop and `390px` mobile browser inspection across Setup and Top 5 Results, zero nested cards, zero Letterboxd traits, and passing `pytest`, `ruff`, `pip-audit`, `npm test`, `npm run lint`, `npm run build`, and `npm audit`.
