import "@testing-library/jest-dom/vitest";
import { act, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../src/App";
import { AuthModal } from "../src/components/auth/AuthModal";
import { BrandMark } from "../src/components/BrandMark";
import { ErrorBoundary } from "../src/components/ErrorBoundary";
import { LegalModal } from "../src/components/LegalModal";
import { FinalStage } from "../src/components/game/FinalStage";
import { LocalGameFlow } from "../src/components/game/LocalGameFlow";
import { RevealCard } from "../src/components/game/RevealCard";
import { SwipeDeck } from "../src/components/game/SwipeDeck";
import { TitlePickerModal } from "../src/components/game/TitlePickerModal";
import { WatchlistDrawer } from "../src/components/game/WatchlistDrawer";
import { HomeFeed } from "../src/components/home/HomeFeed";
import { Poster } from "../src/components/Poster";
import { QrCodeSvg } from "../src/components/QrCodeSvg";
import { RegionMenu } from "../src/components/RegionMenu";
import { useGameRoom } from "../src/hooks/useGameRoom";
import type { TitleItem } from "../src/types";
import type { GameRoomPublicState } from "../src/types/game";
import { recordWeeklyReturnIfEligible } from "../src/utils/analytics";
import { mergeLocalAndCloudProfile } from "../src/utils/profileMerge";
import { buildShareSummaryText } from "../src/utils/shareNightCard";
import { isSafePosterUrl } from "../src/utils/urlSafety";

const MOCK_TITLES: TitleItem[] = [
  {
    id: "movie:27205",
    tmdb_id: 27205,
    title: "El Origen (Inception)",
    original_title: "Inception",
    media_type: "movie",
    year: 2010,
    runtime_minutes: 148,
    genres: ["Ciencia ficción", "Acción"],
    overview: "Ladrón de sueños.",
    keywords: ["sueños"],
    director: "Christopher Nolan",
    rating: 8.4,
    poster_url: "",
    platforms_mx: ["max", "prime"],
  },
  {
    id: "movie:329865",
    tmdb_id: 329865,
    title: "La Llegada (Arrival)",
    original_title: "Arrival",
    media_type: "movie",
    year: 2016,
    runtime_minutes: 116,
    genres: ["Ciencia ficción", "Drama"],
    overview: "Una lingüista trabaja con el ejército para comunicarse con extraterrestres.",
    keywords: ["tiempo"],
    director: "Denis Villeneuve",
    rating: 7.9,
    poster_url: "",
    platforms_mx: ["prime", "netflix"],
  },
];

function installMockFetch() {
  vi.stubGlobal(
    "fetch",
    vi.fn((input: string | URL) => {
      const url = String(input);
      if (url.includes("/api/game/home")) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              hero: MOCK_TITLES[0],
              region: "MX",
              rows: [
                {
                  id: "trending",
                  title: "Tendencias en México",
                  subtitle: "Lo más destacado hoy",
                  items: [MOCK_TITLES[1]],
                },
              ],
            }),
        });
      }
      if (url.includes("/api/game/solo-pick")) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              item: MOCK_TITLES[1],
              reason: "Una apuesta segura de 7.9★ disponible en tus plataformas.",
            }),
        });
      }
      if (url.includes("/api/search")) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              mode: "demo",
              results: MOCK_TITLES,
              total: MOCK_TITLES.length,
              has_more: false,
            }),
        });
      }
      if (url.includes("/api/search")) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ mode: "demo", results: MOCK_TITLES, total: MOCK_TITLES.length, has_more: false }),
        });
      }
      if (url.includes("/api/game/deck")) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              mode: "couple",
              catalog_mode: "demo",
              deck: [MOCK_TITLES[0]],
            }),
        });
      }
      if (url.includes("/api/game/finalize")) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              finalists: [MOCK_TITLES[0]],
              match_title_ids: [MOCK_TITLES[0].id],
              insights: [
                {
                  kind: "compatibility",
                  headline: "Pensaron igual en 1 de 1",
                  detail: "Persona 1 y Persona 2 coincidieron el 100% del mazo.",
                },
              ],
            }),
        });
      }
      if (url.endsWith("/api/game/rooms")) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              member_id: "g-host",
              member_token: "tok-secret",
              room: {
                code: "C7M2P9",
                mode: "couple",
                phase: "lobby",
                region: "MX",
                selected_platforms: ["netflix", "prime", "max", "disney"],
                media_type_filter: "all",
                group_mood: "any",
                members: [
                  {
                    id: "g-host",
                    name: "Ana",
                    is_host: true,
                    has_favorites: false,
                    has_proposed: false,
                    swiped_count: 0,
                    used_super_yes: false,
                    has_vetoed: false,
                    has_voted: false,
                  },
                ],
                deck: [],
                rescue_used: false,
                match_title_ids: [],
                finalists: [],
                tied_title_ids: [],
                reveal: null,
                updated_at: 1,
              },
            }),
        });
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
    })
  );
}

describe("Sala Cinematic Home & Game App", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.history.replaceState({}, "", "/");
    installMockFetch();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("renders cinematic Home with Hero, Trending row, and no filter dump on landing", async () => {
    render(<App />);
    expect(screen.getByRole("heading", { level: 1, name: "Kinori" })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: /El Origen \(Inception\)/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Tendencias en México/i })).toBeInTheDocument();
    // Platforms & vibes are hidden inside the Play modal, NOT dumped on landing
    expect(screen.queryByRole("button", { name: "ViX" })).not.toBeInTheDocument();
    expect(screen.getByText(/Powered by/i)).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Código del Norte" })).toHaveAttribute(
      "src",
      "/codigo-del-norte.png"
    );
  });

  it("supports individual experience: 'Elige por mí', detail modal, and 'Armar Sala con esta vibra'", async () => {
    render(<App />);
    await screen.findByRole("heading", { name: /El Origen \(Inception\)/i });

    fireEvent.click(screen.getByRole("button", { name: /Elige por mí/i }));
    expect(
      await screen.findByText(/Una apuesta segura de 7.9★/i)
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Armar Sala con esta vibra/i }));
    expect(await screen.findByText(/Mazo inspirado en esta vibra/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /60 s.*Pareja/i })).toHaveAttribute(
      "aria-pressed",
      "true"
    );

    // Expand mobile-first settings panel and verify all 9 platforms & 6 vibes render cleanly
    const dialog = screen.getByRole("dialog", { name: /Jugar en Sala/i });
    fireEvent.click(within(dialog).getByRole("button", { name: /Ajustes:/i }));
    expect(within(dialog).getByRole("button", { name: "Netflix" })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "MUBI" })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Clásico / Nostalgia" })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Películas" })).toBeInTheDocument();
  });

  it("opens PlayRoomModal and creates a live Couple room with QR code and 1/2 cap", async () => {
    render(<App />);
    await screen.findByRole("heading", { name: /El Origen \(Inception\)/i });

    fireEvent.click(screen.getByRole("button", { name: /Jugar en Sala/i }));
    fireEvent.change(await screen.findByLabelText(/Tu nombre/i), { target: { value: "Ana" } });
    fireEvent.click(screen.getByRole("button", { name: /Crear sala \(Pareja\)/i }));

    expect(await screen.findByText(/Código C7M2P9/i)).toBeInTheDocument();
    expect(screen.getByText(/Jugadores en sala \(1\/2\)/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Copiar enlace/i })).toBeInTheDocument();
    expect(await screen.findByRole("img", { name: /Código QR para unirse a la sala/i })).toBeInTheDocument();
  });

  it("plays a complete 1-phone Couple match from the Play modal", async () => {
    window.localStorage.setItem("sala.myFavorites.v1", JSON.stringify([MOCK_TITLES[0]]));
    render(<App />);
    await screen.findByRole("heading", { name: /El Origen \(Inception\)/i });

    fireEvent.click(screen.getByRole("button", { name: /Jugar en Sala/i }));
    fireEvent.click(await screen.findByRole("tab", { name: /Un solo celular/i }));
    // Give Persona 2 a favorite so validation passes
    const favBtns = screen.getAllByRole("button", { name: /Favoritas \(/i });
    fireEvent.click(favBtns[1]);
    const p2Picker = await screen.findByRole("dialog", { name: /Favoritos de Persona 2/i });
    fireEvent.click(await within(p2Picker).findByRole("button", { name: /La Llegada/i }));
    fireEvent.click(within(p2Picker).getByRole("button", { name: /Guardar/i }));
    fireEvent.click(screen.getByRole("button", { name: /Empezar en este celular/i }));

    expect(await screen.findByText(/Pásale el celular a Persona 1/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Soy Persona 1/i }));
    fireEvent.click(screen.getByRole("button", { name: /Súper Sí para El Origen/i }));

    expect(await screen.findByText(/Pásale el celular a Persona 2/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Soy Persona 2/i }));
    fireEvent.click(screen.getByRole("button", { name: /Sí quiero ver El Origen/i }));

    expect(await screen.findByText(/¡Match unánime!/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /¡Verla hoy!/i }));
    expect(await screen.findByText(/Pensaron igual en 1 de 1/i)).toBeInTheDocument();
  });
});

describe("urlSafety and Poster", () => {
  it("allows only HTTPS allowlisted poster hosts", () => {
    expect(isSafePosterUrl("https://image.tmdb.org/t/p/w500/abc.jpg")).toBe(true);
    expect(isSafePosterUrl("https://static.tvmaze.com/uploads/images/medium.jpg")).toBe(true);
    expect(isSafePosterUrl("https://m.media-amazon.com/images/M/poster.jpg")).toBe(true);
    expect(isSafePosterUrl("http://image.tmdb.org/t/p/w500/abc.jpg")).toBe(false);
    expect(isSafePosterUrl("javascript:alert(1)")).toBe(false);
  });

  it("renders safe poster image with no-referrer", () => {
    render(
      <Poster
        item={{
          id: "movie:1",
          title: "Test Película",
          year: 2022,
          media_type: "movie",
          poster_url: "https://image.tmdb.org/t/p/w500/first.jpg",
        }}
      />
    );
    expect(screen.getByRole("img", { name: "Test Película" })).toHaveAttribute(
      "referrerPolicy",
      "no-referrer"
    );
  });
});

describe("TitlePickerModal search helper", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("fetches debounced results via /api/search and returns selected title", async () => {
    const fetchSpy = vi.fn((input: string | URL) => {
      expect(String(input)).toContain("/api/search?");
      return Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve({
            mode: "demo",
            results: MOCK_TITLES,
            total: MOCK_TITLES.length,
            has_more: false,
          }),
      });
    });
    vi.stubGlobal("fetch", fetchSpy);

    const onConfirm = vi.fn();
    const onClose = vi.fn();
    render(
      <TitlePickerModal
        title="Buscar en Sala"
        subtitle="Subtítulo"
        region="MX"
        maxSelections={1}
        selected={[]}
        onConfirm={onConfirm}
        onClose={onClose}
      />
    );

    const pickBtn = await screen.findByRole("button", { name: /La Llegada \(Arrival\)/i });
    fireEvent.click(pickBtn);
    fireEvent.click(screen.getByRole("button", { name: /Guardar/i }));
    expect(onConfirm).toHaveBeenCalledWith([MOCK_TITLES[1]]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("Milestone 3 regressions: Differentiation, LocalGameFlow, Modals & useGameRoom", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.history.replaceState({}, "", "/");
    installMockFetch();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("wires PlayRoomModal Duración máxima quick-lock, preserves Player 3 across mode toggle, and closes on Escape", async () => {
    const fetchSpy = vi.fn((input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/game/home")) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ hero: MOCK_TITLES[0], region: "MX", rows: [] }),
        });
      }
      if (url.includes("/api/search")) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ mode: "demo", results: MOCK_TITLES, total: MOCK_TITLES.length, has_more: false }),
        });
      }
      if (url.includes("/api/game/deck")) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              mode: "couple",
              catalog_mode: "demo",
              deck: [MOCK_TITLES[1]],
              deck_reasons: { [MOCK_TITLES[1].id]: "Ligera · 116 min · En Prime Video" },
            }),
        });
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}), init });
    });
    vi.stubGlobal("fetch", fetchSpy);

    window.localStorage.setItem("sala.myFavorites.v1", JSON.stringify([MOCK_TITLES[0]]));
    render(<App />);
    await screen.findByRole("heading", { name: /El Origen \(Inception\)/i });

    fireEvent.click(screen.getByRole("button", { name: /Jugar en Sala/i }));

    // Toggle to Amigos, customize Player 3, switch to Pareja, switch back to Amigos -> Player 3 retained
    fireEvent.click(await screen.findByRole("tab", { name: /Un solo celular/i }));
    fireEvent.click(screen.getByRole("button", { name: /Amigos/i }));
    const p3Input = screen.getByLabelText(/Nombre de jugador 3/i);
    fireEvent.change(p3Input, { target: { value: "Carlos" } });

    fireEvent.click(screen.getByRole("button", { name: /60 s.*Pareja/i }));
    expect(screen.queryByLabelText(/Nombre de jugador 3/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Amigos/i }));
    expect(screen.getByLabelText(/Nombre de jugador 3/i)).toHaveValue("Carlos");

    // Switch back to Pareja and test Escape closes modal
    fireEvent.click(screen.getByRole("button", { name: /60 s.*Pareja/i }));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: /Jugar en Sala/i })).not.toBeInTheDocument();

    // Re-open, select < 105 min quick-lock, add Persona 2 favorite, and start local game
    fireEvent.click(screen.getByRole("button", { name: /Jugar en Sala/i }));
    fireEvent.click(await screen.findByRole("button", { name: /Ajustes:/i }));
    fireEvent.click(screen.getByRole("button", { name: /< 105 min/i }));
    fireEvent.click(screen.getByRole("tab", { name: /Un solo celular/i }));
    const favBtns = screen.getAllByRole("button", { name: /Favoritas \(/i });
    fireEvent.click(favBtns[1]);
    const p2Picker = await screen.findByRole("dialog", { name: /Favoritos de Persona 2/i });
    fireEvent.click(await within(p2Picker).findByRole("button", { name: /La Llegada/i }));
    fireEvent.click(within(p2Picker).getByRole("button", { name: /Guardar/i }));
    fireEvent.click(screen.getByRole("button", { name: /Empezar en este celular/i }));

    await screen.findByText(/Pásale el celular a Persona 1/i);
    const deckCall = fetchSpy.mock.calls.find(([url]) => String(url).includes("/api/game/deck"));
    expect(deckCall).toBeDefined();
    const body = JSON.parse(String(deckCall?.[1]?.body ?? "{}")) as {
      max_runtime_minutes?: number | null;
    };
    expect(body.max_runtime_minutes).toBe(105);
  });

  it("renders neutral deck_reasons on SwipeDeck and host 'Cerrar fase con los listos' controls", () => {
    const onAdvanceSwipe = vi.fn();
    render(
      <SwipeDeck
        mode="friends"
        deck={MOCK_TITLES}
        deckReasons={{
          [MOCK_TITLES[0].id]: "Afín a Interestelar · 148 min · En Max",
        }}
        mySwipes={{}}
        usedSuperYes={false}
        isHost={true}
        members={[
          {
            id: "m1",
            name: "Ana",
            is_host: true,
            has_favorites: true,
            has_proposed: true,
            swiped_count: 2,
            used_super_yes: false,
            has_vetoed: false,
            has_voted: false,
          },
          {
            id: "m2",
            name: "Luis",
            is_host: false,
            has_favorites: true,
            has_proposed: false,
            swiped_count: 0,
            used_super_yes: false,
            has_vetoed: false,
            has_voted: false,
          },
        ]}
        onSwipe={() => {}}
        onAdvancePhase={onAdvanceSwipe}
      />
    );

    expect(screen.getByText(/Afín a Interestelar · 148 min · En Max/i)).toBeInTheDocument();
    expect(screen.queryByText(/propuesta de/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Cerrar fase con los listos/i }));
    expect(onAdvanceSwipe).toHaveBeenCalledTimes(1);

    const onAdvanceFinal = vi.fn();
    render(
      <FinalStage
        phase="final_vote"
        finalists={MOCK_TITLES}
        isHost={true}
        mySubmitted={true}
        members={[
          {
            id: "m1",
            name: "Ana",
            is_host: true,
            has_favorites: true,
            has_proposed: false,
            swiped_count: 2,
            used_super_yes: false,
            has_vetoed: false,
            has_voted: true,
          },
          {
            id: "m2",
            name: "Luis",
            is_host: false,
            has_favorites: true,
            has_proposed: false,
            swiped_count: 2,
            used_super_yes: false,
            has_vetoed: false,
            has_voted: false,
          },
        ]}
        onAdvancePhase={onAdvanceFinal}
      />
    );

    const finalBtns = screen.getAllByRole("button", { name: /Cerrar fase con los listos/i });
    fireEvent.click(finalBtns[finalBtns.length - 1]);
    expect(onAdvanceFinal).toHaveBeenCalledTimes(1);
  });

  it("LocalGameFlow skips 'seen' cards for subsequent players, auto-skips 0-remaining turns, and supports same-group rematch", async () => {
    const fetchSpy = vi.fn((input: string | URL) => {
      const url = String(input);
      if (url.includes("/api/game/finalize")) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              finalists: [MOCK_TITLES[1], MOCK_TITLES[0]],
              match_title_ids: [MOCK_TITLES[1].id],
              insights: [
                { kind: "match", headline: "Match rápido", detail: "Coincidieron." },
              ],
              deck_reasons: {
                [MOCK_TITLES[1].id]: "Ideal para hoy · 116 min · En Prime Video",
              },
            }),
        });
      }
      if (url.includes("/api/search")) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ mode: "demo", results: MOCK_TITLES, total: MOCK_TITLES.length, has_more: false }),
        });
      }
      if (url.includes("/api/game/deck")) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              mode: "couple",
              catalog_mode: "demo",
              deck: [MOCK_TITLES[1]],
              deck_reasons: {},
            }),
        });
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
    });
    vi.stubGlobal("fetch", fetchSpy);

    const onMarkWatched = vi.fn();
    const { rerender } = render(
      <LocalGameFlow
        mode="couple"
        region="MX"
        selectedPlatforms={["netflix", "prime", "max", "disney"]}
        mediaTypeFilter="all"
        groupMood="any"
        players={[
          { id: "p1", name: "Ana", favorites: [], proposal: null },
          { id: "p2", name: "Beto", favorites: [], proposal: null },
        ]}
        initialDeck={MOCK_TITLES}
        excludedIds={[]}
        isInWatchlist={() => false}
        onToggleWatchlist={() => {}}
        onRecordNight={() => {}}
        onMarkWatched={onMarkWatched}
        onExit={() => {}}
      />
    );

    // Player 1 marks Card 1 as "seen" and Card 2 as "yes"
    fireEvent.click(screen.getByRole("button", { name: /Soy Ana/i }));
    fireEvent.click(screen.getByRole("button", { name: /Ya vi El Origen/i }));
    expect(onMarkWatched).toHaveBeenCalledWith(MOCK_TITLES[0].id);
    fireEvent.click(screen.getByRole("button", { name: /Sí quiero ver La Llegada/i }));

    // Player 2 only sees 1 card (Card 2) because Card 1 was marked seen
    expect(await screen.findByText(/Desliza 1 carta en secreto/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Soy Beto/i }));
    expect(screen.getByText(/Carta 1 de 1/i)).toBeInTheDocument();
    expect(screen.queryByText(/El Origen \(Inception\)/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Sí quiero ver La Llegada/i }));

    expect(await screen.findByText(/¡Match unánime!/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /¡Verla hoy!/i }));
    expect(await screen.findByText(/2º lugar/i)).toBeInTheDocument();
    expect(screen.getByText(/Ideal para hoy · 116 min · En Prime Video/i)).toBeInTheDocument();

    // "Jugar otra ronda" restarts with the SAME players and excludes winner + seen
    fireEvent.click(screen.getByRole("button", { name: /Jugar otra ronda/i }));
    expect(await screen.findByText(/Pásale el celular a Ana/i)).toBeInTheDocument();
    const rematchDeckCall = fetchSpy.mock.calls.find(([u]) => String(u).includes("/api/game/deck"));
    expect(rematchDeckCall).toBeDefined();

    // Also verify 1-card deck where Player 1 marks "seen" auto-skips Player 2 without soft-lock
    rerender(
      <LocalGameFlow
        key="auto-skip-test"
        mode="couple"
        region="MX"
        selectedPlatforms={["netflix", "prime"]}
        mediaTypeFilter="all"
        groupMood="any"
        players={[
          { id: "p1", name: "Ana", favorites: [], proposal: null },
          { id: "p2", name: "Beto", favorites: [], proposal: null },
        ]}
        initialDeck={[MOCK_TITLES[0]]}
        excludedIds={[]}
        isInWatchlist={() => false}
        onToggleWatchlist={() => {}}
        onRecordNight={() => {}}
        onMarkWatched={() => {}}
        onExit={() => {}}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /Soy Ana/i }));
    fireEvent.click(screen.getByRole("button", { name: /Ya vi El Origen/i }));
    // Should auto-skip Beto and evaluate directly
    expect(await screen.findByText(/¡Match unánime!/i)).toBeInTheDocument();
  });

  it("enforces TitlePickerModal maxLength=100, backdrop click & Escape close, and WatchlistDrawer Escape close", async () => {
    const onClosePicker = vi.fn();
    render(
      <TitlePickerModal
        title="Buscar en Sala"
        subtitle="Subtítulo"
        region="MX"
        maxSelections={1}
        selected={[]}
        onConfirm={() => {}}
        onClose={onClosePicker}
      />
    );
    const input = screen.getByPlaceholderText(/Buscar entre \+2,000/i);
    expect(input).toHaveAttribute("maxLength", "100");

    fireEvent.click(screen.getByRole("dialog", { name: "Buscar en Sala" }));
    expect(onClosePicker).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClosePicker).toHaveBeenCalledTimes(2);

    const onCloseDrawer = vi.fn();
    render(
      <WatchlistDrawer
        myFavorites={[]}
        watchlist={[]}
        history={[]}
        watchedCount={0}
        onEditFavorites={() => {}}
        onRemoveWatchlist={() => {}}
        onClearWatched={() => {}}
        onClose={onCloseDrawer}
      />
    );
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onCloseDrawer).toHaveBeenCalledTimes(1);
  });

  it("handles useGameRoom /me session restore, URL ?game= precedence, WS 1008 stop-reconnect, and leaveGameRoom", async () => {
    const sampleRoom: GameRoomPublicState = {
      code: "Z9X8C7",
      mode: "couple",
      phase: "swiping",
      region: "MX",
      selected_platforms: ["netflix"],
      media_type_filter: "all",
      group_mood: "any",
      max_runtime_minutes: 105,
      members: [
        {
          id: "g-1",
          name: "Ana",
          is_host: true,
          has_favorites: false,
          has_proposed: false,
          swiped_count: 1,
          used_super_yes: false,
          has_vetoed: false,
          has_voted: false,
        },
      ],
      deck: MOCK_TITLES,
      deck_reasons: {},
      rescue_used: false,
      match_title_ids: [],
      finalists: [],
      tied_title_ids: [],
      reveal: null,
      updated_at: 1,
    };

    const sockets: { onopen?: () => void; onclose?: (ev: { code: number }) => void; close: ReturnType<typeof vi.fn> }[] = [];
    class MockWebSocket {
      onopen?: () => void;
      onmessage?: (ev: { data: string }) => void;
      onclose?: (ev: { code: number }) => void;
      onerror?: () => void;
      close = vi.fn();
      constructor() {
        sockets.push(this);
      }
    }
    vi.stubGlobal("WebSocket", MockWebSocket);

    const fetchSpy = vi.fn((input: string | URL) => {
      const url = String(input);
      if (url.endsWith("/me")) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              room: sampleRoom,
              member_id: "g-1",
              swipes: { [MOCK_TITLES[0].id]: "yes" },
              proposal_title_id: null,
              veto_target_id: null,
              final_vote_id: null,
            }),
        });
      }
      if (url.endsWith("/ws-ticket")) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ ticket: "tkt-1", expires_in_seconds: 30 }),
        });
      }
      if (url.endsWith("/leave")) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ status: "left" }) });
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
    });
    vi.stubGlobal("fetch", fetchSpy);

    // 1. Restore from sessionStorage when URL has no ?game=
    window.sessionStorage.setItem(
      "sala.activeRoom.v1",
      JSON.stringify({ code: "Z9X8C7", memberId: "g-1", memberToken: "tok-1" })
    );
    const { result, unmount } = renderHook(() => useGameRoom());

    await waitFor(() => {
      expect(result.current.room?.code).toBe("Z9X8C7");
      expect(sockets.length).toBe(1);
    });
    expect(result.current.mySwipes[MOCK_TITLES[0].id]).toBe("yes");

    // 2. WS close 1008 stops reconnect immediately, clears sessionStorage, and exposes message
    vi.useFakeTimers();
    act(() => {
      sockets[0].onclose?.({ code: 1008 });
    });
    expect(result.current.room).toBeNull();
    expect(result.current.error).toBe("La sala expiró o fue cerrada");
    expect(window.sessionStorage.getItem("sala.activeRoom.v1")).toBeNull();
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(sockets.length).toBe(1);
    vi.useRealTimers();
    unmount();

    // 3. URL ?game=INVITE takes precedence over stale sessionStorage
    window.sessionStorage.setItem(
      "sala.activeRoom.v1",
      JSON.stringify({ code: "OLD999", memberId: "g-old", memberToken: "tok-old" })
    );
    window.history.replaceState({}, "", "/?game=NEW123");
    fetchSpy.mockClear();
    const hook2 = renderHook(() => useGameRoom());
    expect(hook2.result.current.pendingCode).toBe("NEW123");
    expect(hook2.result.current.room).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalledWith(expect.stringContaining("OLD999"), expect.anything());
    hook2.unmount();

    // 4. leave() calls POST /leave and clears sessionStorage
    window.history.replaceState({}, "", "/");
    window.sessionStorage.setItem(
      "sala.activeRoom.v1",
      JSON.stringify({ code: "Z9X8C7", memberId: "g-1", memberToken: "tok-1" })
    );
    const hook3 = renderHook(() => useGameRoom());
    await waitFor(() => {
      expect(hook3.result.current.room?.code).toBe("Z9X8C7");
    });
    act(() => {
      hook3.result.current.leave();
    });
    expect(hook3.result.current.room).toBeNull();
    expect(window.sessionStorage.getItem("sala.activeRoom.v1")).toBeNull();
    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/game/rooms/Z9X8C7/leave",
      expect.objectContaining({ method: "POST" })
    );
    hook3.unmount();
  });

  it("shows non-intrusive feedback when 'Elige por mí' returns empty or fails, and when HomeFeed fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((input: string | URL) => {
        const url = String(input);
        if (url.includes("/api/game/home")) {
          return Promise.resolve({
            ok: false,
            status: 500,
            json: () => Promise.resolve({ detail: "Error de prueba" }),
          });
        }
        if (url.includes("/api/game/solo-pick")) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ item: null, reason: "No hay más opciones disponibles." }),
          });
        }
        return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
      })
    );

    render(<App />);
    expect(await screen.findByText(/No se pudo cargar la portada/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Reintentar/i })).toBeInTheDocument();

    // Verify solo-pick empty feedback when HomeFeed succeeds
    vi.stubGlobal(
      "fetch",
      vi.fn((input: string | URL) => {
        const url = String(input);
        if (url.includes("/api/game/home")) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ hero: MOCK_TITLES[0], region: "MX", rows: [] }),
          });
        }
        if (url.includes("/api/game/solo-pick")) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ item: null, reason: "Ya viste todo en estas plataformas." }),
          });
        }
        return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
      })
    );

    fireEvent.click(screen.getByRole("button", { name: /Reintentar/i }));
    await screen.findByRole("button", { name: /Elige por mí/i });
    fireEvent.click(screen.getByRole("button", { name: /Elige por mí/i }));
    expect(await screen.findByText(/Ya viste todo en estas plataformas/i)).toBeInTheDocument();
  });

  it("RevealCard keeps rel=noopener noreferrer on runner-up links", () => {
    render(
      <RevealCard
        reveal={{
          winner: MOCK_TITLES[0],
          won_by: "vote",
          final_vote_tallies: {},
          vetoed_title: null,
          revealed_proposals: {},
          insights: [],
        }}
        finalists={MOCK_TITLES}
        savedToWatchlist={false}
        onToggleWatchlist={() => {}}
        onPlayAgain={() => {}}
      />
    );
    const links = screen.getAllByRole("link");
    for (const link of links) {
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
    }
  });

  it("strips ?game=CODE from URL after join() so reload restores Guest seat via sessionStorage + /me", async () => {
    const guestRoom: GameRoomPublicState = {
      code: "INV456",
      mode: "couple",
      phase: "lobby",
      region: "MX",
      selected_platforms: ["netflix"],
      media_type_filter: "all",
      group_mood: "any",
      max_runtime_minutes: null,
      members: [
        {
          id: "g-host",
          name: "Ana",
          is_host: true,
          has_favorites: false,
          has_proposed: false,
          swiped_count: 0,
          used_super_yes: false,
          has_vetoed: false,
          has_voted: false,
        },
        {
          id: "g-guest",
          name: "Beto",
          is_host: false,
          has_favorites: false,
          has_proposed: false,
          swiped_count: 0,
          used_super_yes: false,
          has_vetoed: false,
          has_voted: false,
        },
      ],
      deck: [],
      deck_reasons: {},
      rescue_used: false,
      match_title_ids: [],
      finalists: [],
      tied_title_ids: [],
      reveal: null,
      updated_at: 2,
    };

    class MockWebSocket {
      onopen?: () => void;
      onmessage?: (ev: { data: string }) => void;
      onclose?: (ev: { code: number }) => void;
      onerror?: () => void;
      close = vi.fn();
    }
    vi.stubGlobal("WebSocket", MockWebSocket);

    const fetchSpy = vi.fn((input: string | URL) => {
      const url = String(input);
      if (url.endsWith("/join")) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              room: guestRoom,
              member_id: "g-guest",
              member_token: "tok-guest",
            }),
        });
      }
      if (url.endsWith("/me")) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              room: guestRoom,
              member_id: "g-guest",
              swipes: {},
              proposal_title_id: null,
              veto_target_id: null,
              final_vote_id: null,
            }),
        });
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
    });
    vi.stubGlobal("fetch", fetchSpy);

    window.history.replaceState({}, "", "/?game=INV456&utm=share#top");
    const firstMount = renderHook(() => useGameRoom());
    expect(firstMount.result.current.pendingCode).toBe("INV456");

    await act(async () => {
      await firstMount.result.current.join("INV456", "Beto", []);
    });

    expect(firstMount.result.current.room?.code).toBe("INV456");
    expect(window.location.search).toBe("?utm=share");
    expect(window.location.hash).toBe("#top");
    firstMount.unmount();

    // Simulate page reload after joining: URL no longer has ?game=, so sessionStorage + /me restores Guest
    const reloadMount = renderHook(() => useGameRoom());
    await waitFor(() => {
      expect(reloadMount.result.current.room?.code).toBe("INV456");
    });
    expect(reloadMount.result.current.memberId).toBe("g-guest");
    expect(reloadMount.result.current.pendingCode).toBe("");
    reloadMount.unmount();
  });

  it("exposes accessible 'Mi Sala' header label and renders localError visibly inside PlayRoomModal", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((input: string | URL) => {
        const url = String(input);
        if (url.includes("/api/game/home")) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ hero: MOCK_TITLES[0], region: "MX", rows: [] }),
          });
        }
        if (url.includes("/api/search")) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ mode: "demo", results: MOCK_TITLES, total: MOCK_TITLES.length, has_more: false }),
          });
        }
        if (url.includes("/api/game/deck")) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                mode: "couple",
                catalog_mode: "demo",
                deck: [],
                deck_reasons: {},
              }),
          });
        }
        return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
      })
    );

    window.localStorage.setItem("sala.myFavorites.v1", JSON.stringify([MOCK_TITLES[0]]));
    render(<App />);
    await screen.findByRole("heading", { name: /El Origen \(Inception\)/i });

    expect(screen.getByRole("button", { name: /Mi Sala/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Jugar en Sala/i }));
    fireEvent.click(await screen.findByRole("tab", { name: /Un solo celular/i }));
    const favBtns = screen.getAllByRole("button", { name: /Favoritas \(/i });
    fireEvent.click(favBtns[1]);
    const p2Picker = await screen.findByRole("dialog", { name: /Favoritos de Persona 2/i });
    fireEvent.click(await within(p2Picker).findByRole("button", { name: /La Llegada/i }));
    fireEvent.click(within(p2Picker).getByRole("button", { name: /Guardar/i }));
    fireEvent.click(screen.getByRole("button", { name: /Empezar en este celular/i }));

    const dialog = await screen.findByRole("dialog", { name: /Jugar en Sala/i });
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/No encontramos títulos con esos filtros/i);
    expect(dialog).toContainElement(alert);
  });

  it("lets the user mark or unmark a title as seen ('¿Ya la viste?') inside TitleDetailModal", async () => {
    installMockFetch();
    const fetchMock = vi.mocked(globalThis.fetch);
    render(<App />);
    await screen.findByRole("heading", { name: /El Origen \(Inception\)/i });

    const countHomeCalls = () =>
      fetchMock.mock.calls.filter(([u]) => String(u).includes("/api/game/home")).length;

    fireEvent.click(screen.getByRole("button", { name: /Ver ficha/i }));
    const watchedBtn = await screen.findByRole("button", { name: /Marcar como ya vista/i });
    expect(watchedBtn).toHaveAttribute("aria-pressed", "false");

    const beforeYes = countHomeCalls();
    fireEvent.click(watchedBtn);
    expect(watchedBtn).toHaveAttribute("aria-pressed", "true");
    expect(JSON.parse(window.localStorage.getItem("sala.watchedIds.v1") || "[]")).toContain(
      "movie:27205"
    );
    await waitFor(() => expect(countHomeCalls()).toBeGreaterThan(beforeYes));
    await act(async () => {
      await Promise.resolve();
    });

    const beforeNo = countHomeCalls();
    fireEvent.click(watchedBtn);
    expect(watchedBtn).toHaveAttribute("aria-pressed", "false");
    expect(JSON.parse(window.localStorage.getItem("sala.watchedIds.v1") || "[]")).not.toContain(
      "movie:27205"
    );
    await waitFor(() => expect(countHomeCalls()).toBeGreaterThan(beforeNo));
    await act(async () => {
      await Promise.resolve();
    });
  });

  it("RevealCard runs 3-2-1 climax, skips on click, reveals secret proposal plot twist, and copies WhatsApp summary", async () => {
    const originalMatchMedia = window.matchMedia;
    const originalClipboard = navigator.clipboard;
    const writeTextMock = vi.fn().mockResolvedValue(undefined);

    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      writable: true,
      value: { writeText: writeTextMock },
    });

    try {
      render(
        <RevealCard
          reveal={{
            winner: MOCK_TITLES[0],
            won_by: "vote",
            final_vote_tallies: {},
            vetoed_title: null,
            revealed_proposals: { [MOCK_TITLES[0].id]: "Diego" },
            insights: [{ kind: "match", headline: "Alineación", detail: "Coincidieron." }],
          }}
          mode="couple"
          nightNumber={3}
          playerNames={["Ana", "Diego"]}
          finalists={MOCK_TITLES}
          savedToWatchlist={false}
          onToggleWatchlist={() => {}}
          onPlayAgain={() => {}}
        />
      );

      expect(screen.getByText("3")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: /Saltar conteo/i }));

      expect(await screen.findByRole("heading", { name: MOCK_TITLES[0].title })).toBeInTheDocument();
      expect(screen.getByText(/Noche #3/i)).toBeInTheDocument();
      expect(
        screen.getByText(/Sorpresa: era la propuesta secreta de Diego/i)
      ).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: /Copiar texto/i }));
      await waitFor(() => {
        expect(writeTextMock).toHaveBeenCalledTimes(1);
      });
      const copied = String(writeTextMock.mock.calls[0][0]);
      expect(copied).toContain("Kinori · Noche #3");
      expect(copied).toContain(MOCK_TITLES[0].title);
      expect(copied).toContain("Diego");
    } finally {
      Object.defineProperty(window, "matchMedia", {
        configurable: true,
        writable: true,
        value: originalMatchMedia,
      });
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        writable: true,
        value: originalClipboard,
      });
    }
  });

  it("supports rotating Hero, vibe/format filters wired to home & solo-pick, Mis plataformas popover, conditional 'Por ver juntos' row, and inline join-with-code shortcut", async () => {
    const fetchSpy = vi.fn((input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/game/home")) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              hero: MOCK_TITLES[0],
              heroes: [MOCK_TITLES[0], MOCK_TITLES[1]],
              dna_starter_picks: [MOCK_TITLES[0], MOCK_TITLES[1]],
              region: "MX",
              rows: [
                {
                  id: "trending",
                  title: "Tendencias en México",
                  subtitle: "Lo más destacado hoy",
                  items: [MOCK_TITLES[1]],
                },
              ],
            }),
        });
      }
      if (url.includes("/api/game/solo-pick")) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              item: MOCK_TITLES[1],
              reason: "Vibra tensa · 7.9★ disponible en tus plataformas.",
            }),
        });
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}), init });
    });
    vi.stubGlobal("fetch", fetchSpy);

    render(<App />);
    expect(await screen.findByRole("heading", { name: /El Origen \(Inception\)/i })).toBeInTheDocument();

    // 1. Rotating hero switches to second hero
    fireEvent.click(screen.getByRole("button", { name: /Siguiente destacado/i }));
    expect(await screen.findByRole("heading", { name: /La Llegada \(Arrival\)/i })).toBeInTheDocument();

    // 2. ViX is hidden while Mis plataformas popover is closed; opening reveals it & toggles
    expect(screen.queryByRole("button", { name: "ViX" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Mis plataformas/i }));
    const vixBtn = await screen.findByRole("button", { name: "ViX" });
    expect(vixBtn).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(vixBtn);
    expect(vixBtn).toHaveAttribute("aria-pressed", "false");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("button", { name: "ViX" })).not.toBeInTheDocument();

    // 3. Clicking vibe chip 'Tensa' and format 'Series' updates /api/game/home & /api/game/solo-pick payloads
    fireEvent.click(screen.getByRole("button", { name: "Tensa" }));
    fireEvent.click(screen.getByRole("button", { name: "Series" }));
    await waitFor(() => {
      const homeBodies = fetchSpy.mock.calls
        .filter(([u]) => String(u).includes("/api/game/home"))
        .map(([, req]) => JSON.parse(String(req?.body ?? "{}")) as { mood?: string; media_type_filter?: string });
      expect(homeBodies.some((b) => b.mood === "tense" && b.media_type_filter === "tv")).toBe(true);
    });

    fireEvent.click(screen.getByRole("button", { name: /Elige por mí/i }));
    await waitFor(() => {
      const soloCall = fetchSpy.mock.calls.find(([u]) => String(u).includes("/api/game/solo-pick"));
      expect(soloCall).toBeDefined();
      const soloBody = JSON.parse(String(soloCall?.[1]?.body ?? "{}")) as {
        mood?: string;
        media_type_filter?: string;
      };
      expect(soloBody.mood).toBe("tense");
      expect(soloBody.media_type_filter).toBe("tv");
    });
    // Close solo pick detail modal
    fireEvent.keyDown(window, { key: "Escape" });

    // 4. Bookmarking a title shows conditional 'Por ver juntos' row on Home
    expect(screen.queryByRole("heading", { name: /Por ver juntos/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Guardar en Por ver$/i }));
    expect(await screen.findByRole("heading", { name: /Por ver juntos/i })).toBeInTheDocument();

    // 5. Inline 'Unirme con código' shortcut opens PlayRoomModal with code prefilled
    fireEvent.click(screen.getByRole("button", { name: /Unirme con código/i }));
    const codeInput = screen.getByLabelText(/Código de sala/i);
    fireEvent.change(codeInput, { target: { value: "ab99cd" } });
    fireEvent.click(screen.getByRole("button", { name: /^Entrar$/i }));
    const modal = await screen.findByRole("dialog", { name: /Jugar en Sala/i });
    expect(modal).toBeInTheDocument();
    const joinField = modal.querySelector('input[placeholder*="ABC123"], input[value="AB99CD"]');
    expect(joinField).toHaveValue("AB99CD");
  });

  it("HomeFeed auto-advances rotating Hero on timer and pauses on hover", () => {
    vi.useFakeTimers();
    render(
      <HomeFeed
        feed={{
          hero: MOCK_TITLES[0],
          heroes: [MOCK_TITLES[0], MOCK_TITLES[1]],
          rows: [],
          region: "MX",
        }}
        loading={false}
        favoriteIds={new Set()}
        watchlistIds={new Set()}
        soloLoading={false}
        nightCount={0}
        onSelectTitle={() => {}}
        onToggleFavorite={() => {}}
        onToggleWatchlist={() => {}}
        onOpenPlayModal={() => {}}
        onSoloPick={() => {}}
        onOpenDnaDrawer={() => {}}
      />
    );

    expect(screen.getByRole("heading", { name: MOCK_TITLES[0].title })).toBeInTheDocument();

    // Hover pauses auto-advance
    const heroSection = screen.getByRole("region", { name: /Destacado de hoy/i });
    fireEvent.mouseEnter(heroSection);
    act(() => {
      vi.advanceTimersByTime(7000);
    });
    expect(screen.getByRole("heading", { name: MOCK_TITLES[0].title })).toBeInTheDocument();

    // Mouse leave resumes timer -> advances to second hero after 6.5s
    fireEvent.mouseLeave(heroSection);
    act(() => {
      vi.advanceTimersByTime(6500);
    });
    expect(screen.getByRole("heading", { name: MOCK_TITLES[1].title })).toBeInTheDocument();
  });

  it("Phase 1 hardening: survives corrupted localStorage, renders ErrorBoundary, ISO QR, SwipeDeck pointercancel/keyboard, and LocalGameFlow retry", async () => {
    // 1. Corrupted localStorage JSON does not crash App
    window.localStorage.setItem("tanda_my_favorites_v1", "null");
    window.localStorage.setItem("tanda_watchlist_v1", "{}");
    window.localStorage.setItem("tanda_night_history_v1", JSON.stringify([{ broken: true }]));
    window.localStorage.setItem("tanda_watched_ids_v1", "123");
    installMockFetch();
    const { unmount } = render(<App />);
    expect(await screen.findByRole("heading", { level: 1, name: "Kinori" })).toBeInTheDocument();
    unmount();

    // 2. ErrorBoundary catches render crashes and shows recovery actions
    const consoleErr = vi.spyOn(console, "error").mockImplementation(() => {});
    const Boom = () => {
      throw new Error("boom");
    };
    const { unmount: unmountErr } = render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>
    );
    expect(screen.getByText(/Algo salió mal en Kinori/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Recargar página/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Reiniciar datos locales/i })).toBeInTheDocument();
    consoleErr.mockRestore();
    unmountErr();

    // 3. QrCodeSvg renders standard dark modules on white background
    const { unmount: unmountQr } = render(<QrCodeSvg value="https://sala.test/?game=AB12CD" />);
    const qrSvg = screen.getByRole("img", { name: /Código QR/i });
    const bgRect = qrSvg.querySelector("rect");
    expect(bgRect).toHaveAttribute("fill", "#FFFFFF");
    unmountQr();

    // 4. SwipeDeck cancels drag on pointercancel without committing & supports keyboard arrows
    const onSwipe = vi.fn();
    const { unmount: unmountSwipe } = render(
      <SwipeDeck
        mode="couple"
        deck={MOCK_TITLES}
        mySwipes={{}}
        usedSuperYes={false}
        onSwipe={onSwipe}
      />
    );
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(onSwipe).toHaveBeenCalledWith(MOCK_TITLES[0].id, "yes");
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(onSwipe).toHaveBeenCalledWith(MOCK_TITLES[0].id, "no");
    onSwipe.mockClear();
    const card = screen
      .getByRole("heading", { name: MOCK_TITLES[0].title })
      .closest("div[style]") as HTMLElement;
    card.setPointerCapture = vi.fn();
    fireEvent.pointerDown(card, { clientX: 0, pointerId: 1 });
    fireEvent.pointerMove(card, { clientX: 120, pointerId: 1 });
    fireEvent.pointerCancel(card, { pointerId: 1 });
    expect(onSwipe).not.toHaveBeenCalled();
    unmountSwipe();

    // 5. LocalGameFlow shows 'Reintentar' instead of infinite spinner when finalize fails
    let failFinalize = true;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: string | URL) => {
        const url = String(input);
        if (url.includes("/api/game/finalize")) {
          if (failFinalize) {
            return Promise.resolve({
              ok: false,
              status: 500,
              json: () => Promise.resolve({ detail: "Falla temporal" }),
            });
          }
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                finalists: [MOCK_TITLES[0]],
                match_title_ids: [MOCK_TITLES[0].id],
                insights: [],
              }),
          });
        }
        return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
      })
    );
    render(
      <LocalGameFlow
        mode="couple"
        region="MX"
        selectedPlatforms={["netflix"]}
        mediaTypeFilter="all"
        groupMood="any"
        players={[
          { id: "p1", name: "Ana", favorites: [], proposal: null },
          { id: "p2", name: "Beto", favorites: [], proposal: null },
        ]}
        initialDeck={[MOCK_TITLES[0]]}
        excludedIds={[]}
        isInWatchlist={() => false}
        onToggleWatchlist={() => {}}
        onRecordNight={() => {}}
        onMarkWatched={() => {}}
        onExit={() => {}}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /Soy Ana/i }));
    fireEvent.click(screen.getByRole("button", { name: /Sí quiero ver El Origen/i }));
    fireEvent.click(screen.getByRole("button", { name: /Soy Beto/i }));
    fireEvent.click(screen.getByRole("button", { name: /Sí quiero ver El Origen/i }));

    expect(await screen.findByText(/Falla temporal/i)).toBeInTheDocument();
    const retryBtn = screen.getByRole("button", { name: /Reintentar/i });
    failFinalize = false;
    fireEvent.click(retryBtn);
    expect(await screen.findByText(/¡Match unánime!/i)).toBeInTheDocument();
  });

  it("Phase 2 UX: stacked Escape closes only top modal, dedicated invite screen, watchlist pinned deck, empty search state, and lobby WhatsApp/settings", async () => {
    const fetchSpy = vi.fn((input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/game/home")) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ hero: MOCK_TITLES[0], region: "MX", rows: [] }),
        });
      }
      if (url.includes("/api/search")) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({ mode: "demo", results: [], total: 0, has_more: false }),
        });
      }
      if (url.includes("/api/game/deck")) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              mode: "couple",
              catalog_mode: "demo",
              deck: [MOCK_TITLES[0]],
              deck_reasons: {},
            }),
        });
      }
      if (url.endsWith("/api/game/rooms")) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              member_id: "g-host",
              member_token: "tok-secret",
              room: {
                code: "W2P4K8",
                mode: "couple",
                phase: "lobby",
                region: "MX",
                selected_platforms: ["netflix", "prime", "max", "disney"],
                media_type_filter: "all",
                group_mood: "any",
                members: [
                  {
                    id: "g-host",
                    name: "Ana",
                    is_host: true,
                    has_favorites: false,
                    has_proposed: false,
                    swiped_count: 0,
                    used_super_yes: false,
                    has_vetoed: false,
                    has_voted: false,
                  },
                ],
                deck: [],
                rescue_used: false,
                match_title_ids: [],
                finalists: [],
                tied_title_ids: [],
                reveal: null,
                updated_at: 1,
              },
            }),
        });
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}), init });
    });
    vi.stubGlobal("fetch", fetchSpy);

    // 1. Dedicated Invite Flow hides "Crear sala" until clicking "¿Prefieres crear una sala nueva?"
    render(<App />);
    await screen.findByRole("heading", { name: /El Origen \(Inception\)/i });

    fireEvent.click(screen.getByRole("button", { name: /Unirme con código/i }));
    fireEvent.change(screen.getByLabelText(/Código de sala/i), { target: { value: "ZX91QW" } });
    fireEvent.click(screen.getByRole("button", { name: /^Entrar$/i }));
    const inviteDialog = await screen.findByRole("dialog", { name: /Jugar en Sala/i });
    expect(within(inviteDialog).getByRole("button", { name: /Entrar a la sala/i })).toBeInTheDocument();
    expect(within(inviteDialog).queryByRole("button", { name: /Crear sala/i })).not.toBeInTheDocument();

    fireEvent.click(
      within(inviteDialog).getByRole("button", { name: /¿Prefieres crear una sala nueva\?/i })
    );
    expect(within(inviteDialog).getByRole("button", { name: /Crear sala \(Pareja\)/i })).toBeInTheDocument();

    // 2. Stacked Escape: opening TitlePickerModal over PlayRoomModal closes ONLY TitlePickerModal
    fireEvent.click(within(inviteDialog).getByRole("tab", { name: /Un solo celular/i }));
    fireEvent.click(within(inviteDialog).getAllByRole("button", { name: /^Favoritas \(/i })[0]);
    const pickerDialog = await screen.findByRole("dialog", { name: /Favoritos de/i });
    expect(pickerDialog).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: /Favoritos de/i })).not.toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: /Jugar en Sala/i })).toBeInTheDocument();

    // Close PlayRoomModal
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: /Jugar en Sala/i })).not.toBeInTheDocument();

    // 3. "Armar Sala con tu lista" sends pinned_title_ids
    fireEvent.click(screen.getByRole("button", { name: /^Guardar en Por ver$/i }));
    await screen.findByRole("heading", { name: /Por ver juntos/i });
    fireEvent.click(screen.getByRole("button", { name: /Armar Sala con tu lista/i }));
    const listModal = await screen.findByRole("dialog", { name: /Jugar en Sala/i });
    expect(
      within(listModal).getByText(/Mazo con tu lista Por ver juntos/i)
    ).toBeInTheDocument();
    fireEvent.click(within(listModal).getByRole("tab", { name: /Un solo celular/i }));
    fireEvent.click(within(listModal).getByRole("button", { name: /Empezar en este celular/i }));
    await screen.findByText(/Pásale el celular a Persona 1/i);
    const deckCall = fetchSpy.mock.calls.find(([u]) => String(u).includes("/api/game/deck"));
    const deckBody = JSON.parse(String(deckCall?.[1]?.body ?? "{}")) as {
      pinned_title_ids?: string[];
    };
    expect(deckBody.pinned_title_ids).toEqual([MOCK_TITLES[0].id]);

    // Exit local game -> create live room -> verify WhatsApp invite & host Ajustes de la sala
    fireEvent.click(screen.getByRole("button", { name: /Salir/i }));
    await screen.findByRole("heading", { name: /El Origen \(Inception\)/i });
    fireEvent.click(screen.getByRole("button", { name: /Jugar en Sala/i }));
    fireEvent.click(screen.getByRole("button", { name: /Crear sala \(Pareja\)/i }));
    await screen.findByText(/Código W2P4K8/i);
    const waLink = screen.getByRole("link", { name: /Invitar por WhatsApp/i });
    expect(waLink).toHaveAttribute("rel", "noopener noreferrer");
    expect(waLink.getAttribute("href")).toContain("https://wa.me/?text=");
    fireEvent.click(screen.getByRole("button", { name: /Ajustes de la sala/i }));
    expect(screen.getByText(/Duración máxima/i)).toBeInTheDocument();

    // 4. TitlePickerModal empty state copy
    const { unmount } = render(
      <TitlePickerModal
        title="Buscar vacío"
        subtitle="Sub"
        region="MX"
        maxSelections={1}
        selected={[]}
        onConfirm={() => {}}
        onClose={() => {}}
      />
    );
    const searchInput = screen.getByPlaceholderText(/Buscar entre \+2,000/i);
    fireEvent.change(searchInput, { target: { value: "zzzzinexistente" } });
    expect(
      await screen.findByText(/Sin resultados para «zzzzinexistente»/i)
    ).toBeInTheDocument();
    unmount();
  }, 15000);

  it("Phase 3 polish: RegionMenu drops #4A3D34, BrandMark syncs #609BFF beacon, and anti-AI copy replaces ADN/Plot twist", () => {
    // 1. RegionMenu dropdown uses neutral #343A4B border instead of leftover #4A3D34
    const { unmount: unmountRegion } = render(<RegionMenu value="MX" onChange={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: /País del catálogo: México/i }));
    const listbox = screen.getByRole("listbox", { name: /Seleccionar país del catálogo/i });
    expect(listbox.className).not.toContain("4A3D34");
    expect(listbox.className).toContain("343A4B");
    unmountRegion();

    // 2. BrandMark renders synced widescreen cinema emblem with #609BFF beacon
    const { container, unmount: unmountMark } = render(<BrandMark />);
    const rects = container.querySelectorAll("rect");
    expect(rects.length).toBe(3);
    expect(rects[2]).toHaveAttribute("fill", "#609BFF");
    unmountMark();

    // 3. HomeFeed uses "Tus favoritas (opcional)" without "ADN" jargon
    const { unmount: unmountFeed } = render(
      <HomeFeed
        feed={{ hero: MOCK_TITLES[0], heroes: [MOCK_TITLES[0]], rows: [], region: "MX" }}
        loading={false}
        favoriteIds={new Set()}
        watchlistIds={new Set()}
        soloLoading={false}
        nightCount={0}
        onSelectTitle={() => {}}
        onToggleFavorite={() => {}}
        onToggleWatchlist={() => {}}
        onOpenPlayModal={() => {}}
        onSoloPick={() => {}}
        onOpenDnaDrawer={() => {}}
      />
    );
    expect(screen.getByRole("heading", { name: /Tus favoritas \(opcional\)/i })).toBeInTheDocument();
    expect(screen.queryByText(/\bADN\b/i)).not.toBeInTheDocument();
    unmountFeed();

    // 4. Share summary copy uses natural Spanish without "Plot twist"
    const summary = buildShareSummaryText({
      reveal: {
        winner: MOCK_TITLES[0],
        won_by: "match",
        final_vote_tallies: {},
        vetoed_title: null,
        revealed_proposals: { [MOCK_TITLES[0].id]: "Sofía" },
        insights: [],
      },
      mode: "couple",
      nightNumber: 2,
      playerNames: ["Sofía", "Leo"],
    });
    expect(summary).toContain("Sorpresa: era la propuesta secreta de Sofía.");
    expect(summary).not.toMatch(/plot twist/i);
  });

  it("Phase 4 launch: TMDB/JustWatch footer attribution, LegalModal 2-step reset, and public URL in share text", async () => {
    // 1. Public share URL omits localhost and appends canonical public origin
    const localSummary = buildShareSummaryText({
      reveal: {
        winner: MOCK_TITLES[0],
        won_by: "match",
        final_vote_tallies: {},
        vetoed_title: null,
        revealed_proposals: {},
        insights: [],
      },
      publicUrl: "http://localhost:4173",
    });
    expect(localSummary).not.toContain("localhost:4173");
    expect(localSummary).toContain("Decidido con Kinori");

    const publicSummary = buildShareSummaryText({
      reveal: {
        winner: MOCK_TITLES[0],
        won_by: "match",
        final_vote_tallies: {},
        vetoed_title: null,
        revealed_proposals: {},
        insights: [],
      },
      publicUrl: "https://sala.codigodelnorte.mx/",
    });
    expect(publicSummary).toContain("Decidido con Kinori · https://sala.codigodelnorte.mx");

    // 2. Footer shows mandatory TMDB attribution + JustWatch credit + opens LegalModal
    window.localStorage.setItem("sala.prefRegion.v1", "MX");
    window.sessionStorage.setItem("sala.activeRoom.v1", JSON.stringify({ code: "ABC123" }));
    render(<App />);
    await screen.findByRole("heading", { name: /El Origen \(Inception\)/i });

    expect(
      screen.getByText(/This product uses the TMDB API but is not endorsed or certified by TMDB\./i)
    ).toBeInTheDocument();
    expect(screen.getByText(/Disponibilidad de streaming vía JustWatch/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Privacidad y créditos/i }));
    const legalDialog = await screen.findByRole("dialog", { name: /Privacidad y créditos/i });
    const tmdbLink = within(legalDialog).getByRole("link", { name: /TMDB/i });
    const jwLink = within(legalDialog).getByRole("link", { name: /JustWatch/i });
    expect(tmdbLink).toHaveAttribute("rel", "noopener noreferrer");
    expect(jwLink).toHaveAttribute("rel", "noopener noreferrer");

    // 3. 2-step reset confirmation does NOT wipe storage on first click
    fireEvent.click(within(legalDialog).getByRole("button", { name: /Borrar mis datos locales/i }));
    expect(window.localStorage.getItem("sala.prefRegion.v1")).toBe("MX");
    expect(within(legalDialog).getByRole("button", { name: /Confirmar borrado/i })).toBeInTheDocument();
    fireEvent.click(within(legalDialog).getByRole("button", { name: /Cancelar/i }));
    expect(within(legalDialog).getByRole("button", { name: /Borrar mis datos locales/i })).toBeInTheDocument();
  });

  it("Phase 5 migration: migrates legacy tanda_* localStorage keys to sala.* transparently", async () => {
    window.localStorage.setItem("tanda_my_name_v1", "Lucía");
    window.localStorage.setItem("tanda_pref_region_v1", "CO");
    render(<App />);
    await screen.findByRole("heading", { name: /El Origen \(Inception\)/i });

    expect(window.localStorage.getItem("sala.myName.v1")).toBe("Lucía");
    expect(window.localStorage.getItem("tanda_my_name_v1")).toBeNull();
    expect(window.localStorage.getItem("sala.prefRegion.v1")).toBe("CO");
    expect(window.localStorage.getItem("tanda_pref_region_v1")).toBeNull();
  });

  it("Couple compatibility % renders in RevealCard, appears in share summary, and weekly return telemetry fires once per return week", () => {
    const revealWithCompat = {
      winner: MOCK_TITLES[0],
      won_by: "match" as const,
      final_vote_tallies: {},
      vetoed_title: null,
      revealed_proposals: {},
      insights: [],
      compatibility_pct: 87,
      compatibility_agreed: 7,
      compatibility_compared: 8,
    };

    render(
      <RevealCard
        reveal={revealWithCompat}
        mode="couple"
        nightNumber={3}
        playerNames={["Sofía", "Leo"]}
        skipClimax
        savedToWatchlist={false}
        onToggleWatchlist={vi.fn()}
        onPlayAgain={vi.fn()}
      />
    );

    expect(screen.getByText("87%")).toBeInTheDocument();
    expect(screen.getByText(/compatibles en cine/i)).toBeInTheDocument();
    expect(screen.getByText(/Coincidieron en 7 de 8/i)).toBeInTheDocument();

    const summary = buildShareSummaryText({
      reveal: revealWithCompat,
      mode: "couple",
      nightNumber: 3,
      playerNames: ["Sofía", "Leo"],
    });
    expect(summary).toContain("Compatibilidad: 87% (7 de 8)");

    // Weekly return telemetry: week 1 sets baseline (no return_visit), week 2 fires once
    window.localStorage.clear();
    const fetchSpy = vi.fn(() => Promise.resolve({ ok: true }));
    vi.stubGlobal("fetch", fetchSpy);
    expect(recordWeeklyReturnIfEligible(new Date("2026-12-01T12:00:00Z"))).toBe(false);
    expect(recordWeeklyReturnIfEligible(new Date("2026-12-02T12:00:00Z"))).toBe(false);
    expect(recordWeeklyReturnIfEligible(new Date("2026-12-10T12:00:00Z"))).toBe(true);
    expect(recordWeeklyReturnIfEligible(new Date("2026-12-11T12:00:00Z"))).toBe(false);
  });

  it("plays Solo game mode directly from Home Quick-Decide bar without handoff screens and exposes Solo in PlayRoomModal", async () => {
    window.localStorage.setItem("sala.myFavorites.v1", JSON.stringify([MOCK_TITLES[0]]));
    installMockFetch();
    render(<App />);

    // 1. PlayRoomModal shows Solo mode and hides multi-device room tabs when selected
    const playBtn = await screen.findByRole("button", { name: /jugar en sala/i });
    fireEvent.click(playBtn);
    const dialog = await screen.findByRole("dialog", { name: /jugar en sala/i });
    fireEvent.click(within(dialog).getByRole("button", { name: /solo/i }));
    expect(within(dialog).getByRole("button", { name: /empezar mazo solo/i })).toBeInTheDocument();
    expect(within(dialog).queryByRole("tab", { name: /cada quien su celular/i })).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: /cerrar/i }));

    // 2. Clicking "Jugar Solo" on HomeFeed starts swiping immediately (no handoff screen)
    const soloQuickBtn = screen.getByRole("button", { name: /jugar solo/i });
    fireEvent.click(soloQuickBtn);

    expect(await screen.findByText(/Modo Solo · Para ti/i)).toBeInTheDocument();
    expect(screen.queryByText(/Pásale el celular/i)).toBeNull();

    // 3. Super-Yes finishes immediately into MatchOverlay -> RevealCard
    const superBtn = await screen.findByRole("button", { name: /súper sí para el origen/i });
    fireEvent.click(superBtn);

    expect(await screen.findByText(/¡Tu elegida!/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /¡verla hoy!/i }));
    expect(
      await screen.findByRole("heading", { name: /El Origen \(Inception\)/i })
    ).toBeInTheDocument();

    // 4. Clicking the header brand icon returns directly to Home
    fireEvent.click(screen.getByRole("button", { name: /ir al inicio/i }));
    expect(await screen.findByRole("button", { name: /jugar solo/i })).toBeInTheDocument();
  });

  it("Solo mode with 2+ yes swipes goes to Final of 3 (not rescue), supports solo roulette, and hides secret votes", async () => {
    let finalizeCalled = 0;
    let rescueCalled = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: string | URL) => {
        const url = String(input);
        if (url.includes("/api/game/rescue")) {
          rescueCalled += 1;
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ mode: "solo", catalog_mode: "demo", deck: [MOCK_TITLES[0]] }),
          });
        }
        if (url.includes("/api/game/finalize")) {
          finalizeCalled += 1;
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                finalists: MOCK_TITLES,
                match_title_ids: [],
                insights: [
                  {
                    kind: "picky",
                    headline: "Filtro selectivo",
                    detail: "Elegiste 2 de 2 opciones.",
                  },
                ],
              }),
          });
        }
        return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
      })
    );

    render(
      <LocalGameFlow
        mode="solo"
        region="MX"
        selectedPlatforms={["netflix", "prime", "max"]}
        mediaTypeFilter="all"
        groupMood="any"
        players={[{ id: "p-1", name: "Tú", favorites: [], proposal: null }]}
        initialDeck={MOCK_TITLES}
        excludedIds={[]}
        isInWatchlist={() => false}
        onToggleWatchlist={vi.fn()}
        onRecordNight={vi.fn()}
        onMarkWatched={vi.fn()}
        onExit={vi.fn()}
      />
    );

    fireEvent.click(await screen.findByRole("button", { name: /sí quiero ver el origen/i }));
    fireEvent.click(await screen.findByRole("button", { name: /sí quiero ver la llegada/i }));

    expect(await screen.findByText(/Tu Final de 2 · Modo Solo/i)).toBeInTheDocument();
    expect(finalizeCalled).toBe(1);
    expect(rescueCalled).toBe(0);

    fireEvent.click(screen.getByRole("button", { name: /que decida la ruleta/i }));
    expect(await screen.findByText(/Modo Solo · Ruleta/i)).toBeInTheDocument();
    expect(screen.getByText(/La ruleta elige por ti/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^girar ruleta$/i }));

    expect(await screen.findByText(/Elegida por la ruleta/i)).toBeInTheDocument();
    expect(await screen.findByText(/La ruleta decidió por ti/i)).toBeInTheDocument();
    expect(screen.queryByText(/votos secretos/i)).toBeNull();
  });

  it("Solo mode with 0 likes triggers rescue deck, and undoing 'Ya la vi' restores title from excluded list", async () => {
    let rescueCalled = 0;
    let lastFinalizeExcluded: string[] = [];
    const unmarkSpy = vi.fn();

    vi.stubGlobal(
      "fetch",
      vi.fn((input: string | URL, init?: RequestInit) => {
        const url = String(input);
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        if (url.includes("/api/game/rescue")) {
          rescueCalled += 1;
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ mode: "solo", catalog_mode: "demo", deck: [MOCK_TITLES[1]] }),
          });
        }
        if (url.includes("/api/game/finalize")) {
          lastFinalizeExcluded = body.excluded_title_ids ?? [];
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                finalists: [MOCK_TITLES[0]],
                match_title_ids: [],
                insights: [],
              }),
          });
        }
        return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
      })
    );

    render(
      <LocalGameFlow
        mode="solo"
        region="MX"
        selectedPlatforms={["netflix", "prime", "max"]}
        mediaTypeFilter="all"
        groupMood="any"
        players={[{ id: "p-1", name: "Tú", favorites: [], proposal: null }]}
        initialDeck={[MOCK_TITLES[0], MOCK_TITLES[1]]}
        excludedIds={[]}
        isInWatchlist={() => false}
        onToggleWatchlist={vi.fn()}
        onRecordNight={vi.fn()}
        onMarkWatched={vi.fn()}
        onUnmarkWatched={unmarkSpy}
        onExit={vi.fn()}
      />
    );

    // Swipe "Ya la vi" on card 1, then undo before rescue -> card 1 restored & unmarked
    fireEvent.click(await screen.findByRole("button", { name: /ya vi el origen/i }));
    expect(await screen.findByRole("button", { name: /no me late la llegada/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /deshacer/i }));
    expect(unmarkSpy).toHaveBeenCalledWith(MOCK_TITLES[0].id);

    // Now swipe "No" on both cards -> triggers rescue, and excluded_title_ids must NOT contain card 1
    fireEvent.click(await screen.findByRole("button", { name: /no me late el origen/i }));
    fireEvent.click(await screen.findByRole("button", { name: /no me late la llegada/i }));
    await waitFor(() => expect(rescueCalled).toBe(1));
    await waitFor(() => expect(lastFinalizeExcluded).not.toContain(MOCK_TITLES[0].id));
  });

  it("closing a stacked TitlePickerModal inside PlayRoomModal ignores programmatic popstate and keeps PlayRoomModal open", async () => {
    installMockFetch();
    render(<App />);

    fireEvent.click(await screen.findByRole("button", { name: /jugar en sala/i }));
    const playDialog = await screen.findByRole("dialog", { name: /jugar en sala/i });
    fireEvent.click(within(playDialog).getByRole("button", { name: /solo/i }));
    fireEvent.click(within(playDialog).getByRole("button", { name: /favoritas \(0\)/i }));

    const pickerDialog = await screen.findByRole("dialog", { name: /tus favoritas/i });
    fireEvent.click(within(pickerDialog).getByRole("button", { name: /cancelar/i }));

    // Simulate async popstate queued by programmatic history.back()
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate", { state: { salaDialog: "parent" } }));
    });

    expect(screen.getByRole("dialog", { name: /jugar en sala/i })).toBeInTheDocument();
  });

  it("resets mode to Pareja when opening Jugar en Sala after Jugar Solo, opens header Search in 1 click, and uses singular Solo copy on RevealCard", async () => {
    window.localStorage.setItem("sala.myFavorites.v1", JSON.stringify([MOCK_TITLES[0]]));
    installMockFetch();
    render(<App />);

    // 1. Header search opens TitleDetailModal in 1 click (no Guardar footer)
    fireEvent.click(await screen.findByRole("button", { name: /buscar película o serie/i }));
    const searchDialog = await screen.findByRole("dialog", { name: /buscar en kinori/i });
    expect(within(searchDialog).queryByRole("button", { name: /guardar/i })).toBeNull();
    fireEvent.click(await within(searchDialog).findByRole("button", { name: /el origen/i }));
    expect(await screen.findByRole("dialog", { name: /el origen/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /cerrar/i }));

    // 2. Start Jugar Solo -> return home via icon -> open Jugar en Sala -> defaults to Pareja
    fireEvent.click(await screen.findByRole("button", { name: /jugar solo/i }));
    expect(await screen.findByText(/Modo Solo · Para ti/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /ir al inicio/i }));
    fireEvent.click(await screen.findByRole("button", { name: /jugar en sala/i }));
    const roomDialog = await screen.findByRole("dialog", { name: /jugar en sala/i });
    const modeSection = within(roomDialog).getByRole("region", { name: /modo de juego/i });
    expect(within(modeSection).getByRole("button", { name: /pareja/i })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    expect(within(roomDialog).getByRole("button", { name: /crear sala \(pareja\)/i })).toBeInTheDocument();
  });

  it("RevealCard uses singular runner-up prompt and 'Guardada' label in Solo mode", () => {
    const soloReveal = {
      winner: MOCK_TITLES[0],
      won_by: "roulette" as const,
      final_vote_tallies: {},
      vetoed_title: null,
      revealed_proposals: {},
      insights: [],
    };
    render(
      <RevealCard
        reveal={soloReveal}
        mode="solo"
        skipClimax
        finalists={MOCK_TITLES}
        savedToWatchlist={true}
        isInWatchlist={(id) => id === MOCK_TITLES[1].id}
        onToggleWatchlist={vi.fn()}
        onPlayAgain={vi.fn()}
      />
    );
    expect(screen.getByText(/¿Quieres cambiar rápido sin volver a elegir\?/i)).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^guardada$/i })).toHaveLength(2);
    expect(screen.queryByText(/En Por ver juntos/i)).toBeNull();
  });

  it("FinalStage renders dynamic 'Final de 2 · Voto secreto' when 2 finalists remain", () => {
    render(
      <FinalStage
        phase="final_vote"
        finalists={MOCK_TITLES}
        onVote={vi.fn()}
      />
    );
    expect(screen.getByText(/Final de 2 · Voto secreto/i)).toBeInTheDocument();
  });

  it("preserves more than 3 saved favorites when opening Player 0 favorites picker in Solo mode", async () => {
    const fourFavs: TitleItem[] = [
      MOCK_TITLES[0],
      MOCK_TITLES[1],
      { ...MOCK_TITLES[0], id: "movie:157336", tmdb_id: 157336, title: "Interestelar" },
      { ...MOCK_TITLES[1], id: "movie:155", tmdb_id: 155, title: "Batman: El Caballero de la Noche" },
    ];
    window.localStorage.setItem("sala.myFavorites.v1", JSON.stringify(fourFavs));
    installMockFetch();
    render(<App />);

    fireEvent.click(await screen.findByRole("button", { name: /jugar en sala/i }));
    const playDialog = await screen.findByRole("dialog", { name: /jugar en sala/i });
    fireEvent.click(within(playDialog).getByRole("button", { name: /solo/i }));

    expect(within(playDialog).getByRole("button", { name: /favoritas \(4\)/i })).toBeInTheDocument();
  });

  it("Supabase optional accounts: mergeLocalAndCloudProfile dedupes/caps, AuthModal validates email, WatchlistDrawer shows auth bar, LegalModal confirms account deletion", async () => {
    // 1. mergeLocalAndCloudProfile deduplicates, preserves guest picks, respects caps & max(total_nights)
    const manyFavs = Array.from({ length: 15 }, (_, idx) => ({
      ...MOCK_TITLES[0],
      id: `movie:${idx + 1}`,
      title: `Peli ${idx + 1}`,
    }));
    const merged = mergeLocalAndCloudProfile(
      {
        display_name: "",
        region: "MX",
        selected_platforms: ["netflix"],
        favorites: manyFavs.slice(0, 8),
        watchlist: [MOCK_TITLES[0]],
        watched_ids: ["movie:1", "movie:2"],
        night_history: [
          {
            id: "n1",
            dateIso: "2026-12-01T20:00:00.000Z",
            mode: "couple",
            winnerId: "movie:1",
            winnerTitle: "Peli 1",
            players: ["Ana", "Leo"],
          },
        ],
        total_nights: 2,
      },
      {
        display_name: "Ana",
        region: "ES",
        selected_platforms: ["max"],
        favorites: manyFavs.slice(5),
        watchlist: [MOCK_TITLES[0], MOCK_TITLES[1]],
        watched_ids: ["movie:2", "movie:3"],
        night_history: [
          {
            id: "n1-new",
            dateIso: "2026-12-05T20:00:00.000Z",
            mode: "couple",
            winnerId: "movie:1",
            winnerTitle: "Peli 1",
            players: ["Ana", "Leo"],
          },
          {
            id: "n2",
            dateIso: "2026-12-04T20:00:00.000Z",
            mode: "friends",
            winnerId: "movie:9",
            winnerTitle: "Peli 9",
            players: ["Ana", "Leo", "Sam"],
          },
        ],
        total_nights: 7,
      }
    );
    expect(merged.display_name).toBe("Ana");
    expect(merged.region).toBe("MX");
    expect(merged.selected_platforms).toEqual(["netflix"]);
    expect(merged.favorites).toHaveLength(12);
    expect(merged.watchlist.map((w) => w.id)).toEqual([MOCK_TITLES[0].id, MOCK_TITLES[1].id]);
    expect(merged.watched_ids).toEqual(["movie:2", "movie:3", "movie:1"]);
    expect(merged.night_history).toHaveLength(2);
    expect(merged.night_history[0].id).toBe("n1-new");
    expect(merged.total_nights).toBe(7);

    // 2. AuthModal validates email/password and submits sign-in / sign-up without email links
    const onSignIn = vi.fn().mockResolvedValue(undefined);
    const onSignUp = vi.fn().mockResolvedValue(undefined);
    const onCloseAuth = vi.fn();
    const { unmount: unmountAuth } = render(
      <AuthModal onSignIn={onSignIn} onSignUp={onSignUp} onClose={onCloseAuth} />
    );
    expect(screen.getByText(/Opcional · Puedes seguir jugando en Kinori sin crear cuenta/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Entrar$/i }));
    expect(await screen.findByText(/Escribe un correo electrónico válido/i)).toBeInTheDocument();
    expect(onSignIn).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/Correo electrónico/i), {
      target: { value: "ana@example.com" },
    });
    fireEvent.change(screen.getByLabelText(/Contraseña/i), {
      target: { value: "12345" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Entrar$/i }));
    expect(await screen.findByText(/al menos 6 caracteres/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /Crear cuenta/i }));
    fireEvent.change(screen.getByLabelText(/Contraseña/i), {
      target: { value: "secreta123" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Crear cuenta$/i }));
    await waitFor(() => expect(onSignUp).toHaveBeenCalledWith("ana@example.com", "secreta123"));
    expect(onCloseAuth).toHaveBeenCalledTimes(1);
    unmountAuth();

    // 3. WatchlistDrawer displays optional auth strip
    const onOpenAuth = vi.fn();
    const { rerender: rerenderDrawer, unmount: unmountDrawer } = render(
      <WatchlistDrawer
        myFavorites={[]}
        watchlist={[]}
        history={[]}
        watchedCount={0}
        authConfigured
        userEmail={null}
        onOpenAuth={onOpenAuth}
        onEditFavorites={vi.fn()}
        onRemoveWatchlist={vi.fn()}
        onClearWatched={vi.fn()}
        onClose={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /Iniciar sesión/i }));
    expect(onOpenAuth).toHaveBeenCalledTimes(1);

    const onSignOut = vi.fn();
    rerenderDrawer(
      <WatchlistDrawer
        myFavorites={[]}
        watchlist={[]}
        history={[]}
        watchedCount={0}
        authConfigured
        userEmail="ana@example.com"
        syncStatus="synced"
        onSignOut={onSignOut}
        onEditFavorites={vi.fn()}
        onRemoveWatchlist={vi.fn()}
        onClearWatched={vi.fn()}
        onClose={vi.fn()}
      />
    );
    expect(screen.getByText("ana@example.com")).toBeInTheDocument();
    expect(screen.getByText(/Sincronizado en la nube/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Cerrar sesión/i }));
    expect(onSignOut).toHaveBeenCalledTimes(1);
    unmountDrawer();

    // 4. LegalModal 2-step cloud account deletion
    const onDeleteAccount = vi.fn().mockResolvedValue(undefined);
    render(
      <LegalModal
        userEmail="ana@example.com"
        onDeleteAccount={onDeleteAccount}
        onClose={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /Eliminar mi cuenta y datos de la nube/i }));
    expect(onDeleteAccount).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Confirmar eliminación de cuenta/i }));
    await waitFor(() => expect(onDeleteAccount).toHaveBeenCalledTimes(1));
  });

  it("Production fixes: validates missing favorites in Solo/Pareja, renders honest HomeFeed error/empty states, and returns to Mi Sala after editing favorites", async () => {
    installMockFetch();
    const { unmount } = render(<App />);

    // 1. P1-4: Starting Jugar Solo with 0 favorites opens PlayRoomModal with specific validation message
    fireEvent.click(await screen.findByRole("button", { name: /jugar solo/i }));
    const soloModal = await screen.findByRole("dialog", { name: /jugar en sala/i });
    expect(within(soloModal).getByRole("alert")).toHaveTextContent(
      /Elige al menos 1 título favorito para armar tu mazo Solo/i
    );

    // Switching to Pareja -> Un solo celular with 0 favorites shows specific missing players validation
    fireEvent.click(within(soloModal).getByRole("button", { name: /60 s.*Pareja/i }));
    fireEvent.click(within(soloModal).getByRole("tab", { name: /Un solo celular/i }));
    fireEvent.click(within(soloModal).getByRole("button", { name: /Empezar en este celular/i }));
    expect(within(soloModal).getByRole("alert")).toHaveTextContent(
      /Persona 1 \(0\/1\), Persona 2 \(0\/1\)/i
    );
    fireEvent.click(within(soloModal).getByRole("button", { name: /Cerrar/i }));

    // 2. P2-6: Mi Sala -> Editar -> Guardar returns directly to Mi Sala (and clears stale errors)
    fireEvent.click(screen.getByRole("button", { name: /Mi Sala/i }));
    const drawer = await screen.findByRole("dialog", { name: /Tus favoritas y Por ver juntos/i });
    fireEvent.click(within(drawer).getByRole("button", { name: /Agregar favoritas/i }));
    const favPicker = await screen.findByRole("dialog", { name: /Tus favoritas/i });
    fireEvent.click(await within(favPicker).findByRole("button", { name: /El Origen/i }));
    fireEvent.click(within(favPicker).getByRole("button", { name: /Guardar/i }));
    expect(
      await screen.findByRole("dialog", { name: /Tus favoritas y Por ver juntos/i })
    ).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    unmount();

    // 3. P0-1 UI: HomeFeed shows honest error state (not 'Activar todas las plataformas') on API error
    const onRetryHome = vi.fn();
    const { rerender } = render(
      <HomeFeed
        feed={null}
        loading={false}
        homeError="No se pudo cargar la portada."
        favoriteIds={new Set()}
        watchlistIds={new Set()}
        region="MX"
        selectedPlatforms={["netflix", "prime", "max", "disney", "apple_tv", "vix", "paramount", "crunchyroll", "mubi"]}
        activeMood="light"
        mediaTypeFilter="movie"
        soloLoading={false}
        nightCount={0}
        onSelectTitle={vi.fn()}
        onToggleFavorite={vi.fn()}
        onToggleWatchlist={vi.fn()}
        onOpenPlayModal={vi.fn()}
        onSoloPick={vi.fn()}
        onOpenDnaDrawer={vi.fn()}
        onRetryHome={onRetryHome}
        onSelectAllPlatforms={vi.fn()}
        onResetDiscoveryFilters={vi.fn()}
      />
    );
    expect(screen.getByText(/No pudimos cargar el catálogo/i)).toBeInTheDocument();
    expect(screen.queryByText(/Activar todas las plataformas/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Reintentar/i }));
    expect(onRetryHome).toHaveBeenCalledTimes(1);

    // 4. P0-1 UI: All 9/9 platforms active with empty result offers 'Ver todo el catálogo', not 'Activar todas las plataformas'
    rerender(
      <HomeFeed
        feed={{ hero: null, heroes: [], rows: [], region: "MX" }}
        loading={false}
        homeError={null}
        favoriteIds={new Set()}
        watchlistIds={new Set()}
        region="MX"
        selectedPlatforms={["netflix", "prime", "max", "disney", "apple_tv", "vix", "paramount", "crunchyroll", "mubi"]}
        activeMood="light"
        mediaTypeFilter="movie"
        soloLoading={false}
        nightCount={0}
        onSelectTitle={vi.fn()}
        onToggleFavorite={vi.fn()}
        onToggleWatchlist={vi.fn()}
        onOpenPlayModal={vi.fn()}
        onSoloPick={vi.fn()}
        onOpenDnaDrawer={vi.fn()}
        onSelectAllPlatforms={vi.fn()}
        onResetDiscoveryFilters={vi.fn()}
      />
    );
    expect(screen.getByRole("button", { name: /Ver todo el catálogo/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Activar todas las plataformas/i })).toBeNull();
  });

  it("completes LocalGameFlow with 4 saved favorites and maps raw Pydantic validation errors to Spanish", async () => {
    const fourFavs: TitleItem[] = [
      MOCK_TITLES[0],
      MOCK_TITLES[1],
      {
        ...MOCK_TITLES[0],
        id: "movie:157336",
        tmdb_id: 157336,
        title: "Interestelar",
      },
      {
        ...MOCK_TITLES[0],
        id: "movie:155",
        tmdb_id: 155,
        title: "El Caballero Oscuro",
      },
    ];
    let finalizeFavIds: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((input: string | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes("/api/game/finalize")) {
          const parsed = JSON.parse(String(init?.body ?? "{}")) as {
            members?: { favorite_title_ids?: string[] }[];
          };
          finalizeFavIds = parsed.members?.[0]?.favorite_title_ids ?? [];
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                finalists: [MOCK_TITLES[1]],
                match_title_ids: [MOCK_TITLES[1].id],
                insights: [],
                deck_reasons: {},
              }),
          });
        }
        return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
      })
    );

    const { unmount } = render(
      <LocalGameFlow
        mode="solo"
        region="MX"
        selectedPlatforms={["netflix", "prime"]}
        mediaTypeFilter="all"
        groupMood="any"
        players={[{ id: "p1", name: "Tú", favorites: fourFavs, proposal: null }]}
        initialDeck={[MOCK_TITLES[1]]}
        excludedIds={[]}
        isInWatchlist={() => false}
        onToggleWatchlist={vi.fn()}
        onRecordNight={vi.fn()}
        onMarkWatched={vi.fn()}
        onExit={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /Sí quiero ver La Llegada/i }));
    expect(await screen.findByRole("button", { name: /¡Verla hoy!/i })).toBeInTheDocument();
    expect(finalizeFavIds).toHaveLength(4);
    unmount();

    // If backend ever returns raw Pydantic English error, UI maps it to Spanish
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve({
          ok: false,
          status: 422,
          json: () =>
            Promise.resolve({
              detail: "Los datos enviados no son válidos.",
              errors: [
                {
                  field: "members.0.favorite_title_ids",
                  message: "List should have at most 3 items after validation, not 4",
                },
              ],
            }),
        })
      )
    );

    render(
      <LocalGameFlow
        mode="solo"
        region="MX"
        selectedPlatforms={["netflix", "prime"]}
        mediaTypeFilter="all"
        groupMood="any"
        players={[{ id: "p1", name: "Tú", favorites: fourFavs, proposal: null }]}
        initialDeck={[MOCK_TITLES[1]]}
        excludedIds={[]}
        isInWatchlist={() => false}
        onToggleWatchlist={vi.fn()}
        onRecordNight={vi.fn()}
        onMarkWatched={vi.fn()}
        onExit={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /Sí quiero ver La Llegada/i }));
    const errText = await screen.findByText(/Demasiados títulos seleccionados \(máximo 3\)/i);
    expect(errText).toBeInTheDocument();
    expect(screen.queryByText(/List should have at most/i)).toBeNull();
  });
});
