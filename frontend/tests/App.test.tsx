import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "../src/App";
import { Poster } from "../src/components/Poster";
import { TitleSearch } from "../src/components/TitleSearch";
import { Top5Results } from "../src/components/Top5Results";
import type { RecommendResponse, TitleItem } from "../src/types";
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
  {
    id: "movie:324857",
    tmdb_id: 324857,
    title: "Spider-Man: Un Nuevo Universo",
    original_title: "Spider-Man: Into the Spider-Verse",
    media_type: "movie",
    year: 2018,
    runtime_minutes: 117,
    genres: ["Animación", "Acción"],
    overview: "Miles Morales descubre el multiverso.",
    keywords: ["multiverso"],
    rating: 8.4,
    poster_url: "",
    platforms_mx: ["netflix", "disney"],
  },
];

const MOCK_RECOMMEND_RESPONSE: RecommendResponse = {
  mode: "demo",
  effective_max_runtime: 140,
  total_candidates_evaluated: 12,
  region: "MX",
  group_mood: "any",
  has_more_candidates: true,
  recommendations: [
    {
      group_score: 88.5,
      min_person_score: 84.0,
      item: MOCK_TITLES[1],
      explanations: [
        {
          participant_name: "Ana",
          match_score: 91.0,
          closest_favorite_title: "Interestelar",
          shared_genres: ["Ciencia ficción"],
          reason: "Afín a 'Interestelar' por Ciencia ficción.",
        },
        {
          participant_name: "Diego",
          match_score: 84.0,
          closest_favorite_title: "Coco",
          shared_genres: ["Drama"],
          reason: "Afín a 'Coco' por Drama.",
        },
      ],
    },
  ],
};

function installFetchMock() {
  return vi.fn((input: string | URL) => {
    const url = String(input);
    if (url.includes("/api/search")) {
      return Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve({
            mode: "demo",
            results: MOCK_TITLES,
          }),
      });
    }
    if (url.includes("/api/recommend")) {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve(MOCK_RECOMMEND_RESPONSE),
      });
    }
    if (url.endsWith("/api/rooms")) {
      return Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve({
            member_id: "m-1",
            member_token: "tok-123",
            room: {
              code: "A4K9P2",
              region: "MX",
              selected_platforms: ["netflix", "prime"],
              media_type_filter: "all",
              group_mood: "any",
              members: [
                {
                  id: "m-1",
                  name: "Ana",
                  is_host: true,
                  favorite_titles: [],
                  avoided_genres: [],
                  max_runtime_minutes: null,
                  ready: false,
                },
              ],
              dismissed_title_ids: [],
              results: null,
              votes: {},
              roulette_winner_id: null,
              updated_at: 1,
            },
          }),
      });
    }
    return Promise.resolve({
      ok: true,
      json: () =>
        Promise.resolve({
          genres: ["Acción", "Ciencia ficción", "Drama", "Terror"],
          platforms: {
            netflix: "Netflix",
            prime: "Amazon Prime Video",
            max: "Max",
            disney: "Disney+",
            apple_tv: "Apple TV",
            vix: "ViX",
            paramount: "Paramount+",
            crunchyroll: "Crunchyroll",
            mubi: "MUBI",
          },
          mode: "demo",
          total_demo_titles: 62,
        }),
    });
  });
}

describe("App", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.stubGlobal("fetch", installFetchMock());
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  });

  it("renders Tanda brand, region selector, 9 platforms, and tabbed participant bar up to 5 people", async () => {
    const { container } = render(<App />);
    expect(screen.getByRole("heading", { name: "Tanda" })).toBeInTheDocument();
    expect(
      screen.queryByText(new RegExp(["cine", "match"].join(""), "i"))
    ).not.toBeInTheDocument();
    const header = container.querySelector("header");
    expect(header?.querySelector("svg circle")).toBeNull();

    expect(screen.getByLabelText(/País del catálogo/i)).toBeInTheDocument();
    const platformSection = container.querySelector(
      'section[aria-label="Plataformas y vibra del grupo"]'
    );
    expect(platformSection?.querySelectorAll(".rounded-full").length).toBe(0);
    for (const [id, label] of [
      ["netflix", "Netflix"],
      ["prime", "Prime Video"],
      ["max", "Max"],
      ["disney", "Disney+"],
      ["apple_tv", "Apple TV"],
      ["vix", "ViX"],
      ["paramount", "Paramount+"],
      ["crunchyroll", "Crunchyroll"],
      ["mubi", "MUBI"],
    ] as const) {
      const btn = screen.getByRole("button", { name: label });
      expect(btn).toBeInTheDocument();
      const iconImg = btn.querySelector("img");
      expect(iconImg).not.toBeNull();
      expect(iconImg).toHaveAttribute("src", `/platforms/${id}.png`);
    }
    expect(screen.getByRole("button", { name: "Ligera" })).toBeInTheDocument();

    expect(screen.getByRole("tablist", { name: /Integrantes de la sesión/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Persona 1/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Persona 2/i })).toBeInTheDocument();

    const addBtn = screen.getByRole("button", { name: /Agregar persona/i });
    fireEvent.click(addBtn);
    fireEvent.click(addBtn);
    fireEvent.click(addBtn);

    await waitFor(() => {
      expect(screen.getByRole("tab", { name: /Persona 5/i })).toBeInTheDocument();
    });
    expect(screen.queryByRole("button", { name: /Agregar persona/i })).not.toBeInTheDocument();
    await screen.findByRole("button", { name: /El Origen \(Inception\)/i });
  });

  it("shows validation alert when clicking Ver Top 5 without 2 favorite titles", async () => {
    render(<App />);
    await screen.findByRole("button", { name: /El Origen \(Inception\)/i });
    const submitBtn = screen.getByRole("button", { name: /Ver Top 5/i });
    fireEvent.click(submitBtn);
    expect(
      await screen.findByText(/Cada integrante necesita nombre y al menos 2 títulos elegidos/i)
    ).toBeInTheDocument();
  });

  it("expands optional filters on demand, caps search length, and selects a poster from grid", async () => {
    render(<App />);
    const searchInput = screen.getByLabelText(/Buscar película o serie/i);
    expect(searchInput).toHaveAttribute("maxLength", "100");

    const toggleFilters = screen.getByRole("button", { name: /Filtros opcionales/i });
    fireEvent.click(toggleFilters);
    expect(screen.getByText(/Duración máxima/i)).toBeInTheDocument();
    expect(screen.getByText(/Géneros a evitar/i)).toBeInTheDocument();

    const posterButton = await screen.findByRole("button", {
      name: /El Origen \(Inception\)/i,
    });
    fireEvent.click(posterButton);
    expect(screen.getByText("1 de 3 elegidos")).toBeInTheDocument();
  });

  it("completes core group recommendation workflow with voting/roulette/dismissal and returns to edit", async () => {
    render(<App />);

    const pickOne = await screen.findByRole("button", { name: /El Origen \(Inception\)/i });
    const pickTwo = await screen.findByRole("button", { name: /La Llegada \(Arrival\)/i });
    fireEvent.click(pickOne);
    fireEvent.click(pickTwo);

    fireEvent.click(screen.getByRole("tab", { name: /Persona 2/i }));
    const p2PickOne = await screen.findByRole("button", { name: /El Origen \(Inception\)/i });
    const p2PickTwo = await screen.findByRole("button", {
      name: /Spider-Man: Un Nuevo Universo/i,
    });
    fireEvent.click(p2PickOne);
    fireEvent.click(p2PickTwo);

    fireEvent.click(screen.getByRole("button", { name: /Ver Top 5/i }));

    expect(
      await screen.findByRole("heading", { name: /Top 1 para el grupo/i })
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /La Llegada \(Arrival\)/i })).toBeInTheDocument();

    const voteBtn = screen.getByRole("button", { name: /Votar a favor de La Llegada/i });
    expect(voteBtn).toHaveTextContent("0");
    fireEvent.click(voteBtn);
    expect(voteBtn).toHaveTextContent("1");
    fireEvent.click(voteBtn);
    expect(voteBtn).toHaveTextContent("2");
    fireEvent.click(voteBtn);
    expect(voteBtn).toHaveTextContent("0");
    fireEvent.click(voteBtn);
    expect(voteBtn).toHaveTextContent("1");

    fireEvent.click(screen.getByRole("button", { name: /Ruleta de desempate/i }));
    expect(screen.getByText(/Elegida por ruleta/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Ya la vimos/i }));
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: /Top 1 para el grupo/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Editar sesión/i }));
    expect(screen.getByRole("tablist", { name: /Integrantes de la sesión/i })).toBeInTheDocument();
  });

  it("hides ViX when switching region to ES and restores it on MX", async () => {
    render(<App />);
    await screen.findByRole("button", { name: /El Origen \(Inception\)/i });

    expect(screen.getByRole("button", { name: "ViX" })).toBeInTheDocument();
    const regionBtn = screen.getByRole("button", { name: /País del catálogo/i });
    expect(regionBtn.querySelector("svg")).not.toBeNull();
    fireEvent.click(regionBtn);
    const listbox = screen.getByRole("listbox", { name: /Seleccionar país del catálogo/i });
    expect(listbox).toBeInTheDocument();
    expect(listbox.querySelectorAll('[role="option"] svg[viewBox="0 0 21 15"]').length).toBe(7);

    fireEvent.click(screen.getByRole("option", { name: "España" }));
    expect(
      screen.queryByRole("listbox", { name: /Seleccionar país del catálogo/i })
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "ViX" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /País del catálogo/i }));
    fireEvent.click(screen.getByRole("option", { name: "México" }));
    expect(screen.getByRole("button", { name: "ViX" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /País del catálogo/i }));
    expect(screen.getByRole("listbox", { name: /Seleccionar país del catálogo/i })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(
      screen.queryByRole("listbox", { name: /Seleccionar país del catálogo/i })
    ).not.toBeInTheDocument();
  });

  it("opens Sala en vivo panel, creates an ephemeral room, and renders QR code SVG", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /Sala en vivo/i }));

    const nameInput = screen.getByLabelText(/Tu nombre para crear sala/i);
    fireEvent.change(nameInput, { target: { value: "Ana" } });
    fireEvent.click(screen.getByRole("button", { name: /Crear sala/i }));

    expect(await screen.findByText("A4K9P2")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /Código QR para unirse a la sala/i })).toBeInTheDocument();
  });
});

describe("urlSafety and Poster", () => {
  it("allows only HTTPS allowlisted poster hosts without credentials or custom ports", () => {
    expect(isSafePosterUrl("https://image.tmdb.org/t/p/w500/abc.jpg")).toBe(true);
    expect(isSafePosterUrl("https://static.tvmaze.com/uploads/images/medium.jpg")).toBe(true);
    expect(isSafePosterUrl("https://m.media-amazon.com/images/M/poster.jpg")).toBe(true);

    expect(isSafePosterUrl("")).toBe(false);
    expect(isSafePosterUrl("http://image.tmdb.org/t/p/w500/abc.jpg")).toBe(false);
    expect(isSafePosterUrl("javascript:alert(1)")).toBe(false);
    expect(isSafePosterUrl("data:image/png;base64,AAAA")).toBe(false);
    expect(isSafePosterUrl("https://user:pass@image.tmdb.org/abc.jpg")).toBe(false);
    expect(isSafePosterUrl("https://image.tmdb.org:8443/abc.jpg")).toBe(false);
    expect(isSafePosterUrl("https://evil.example/poster.jpg")).toBe(false);
  });

  it("renders safe poster image with no-referrer and resets failure when poster_url changes", () => {
    const baseItem = {
      id: "movie:1",
      title: "Test Película",
      year: 2022,
      media_type: "movie" as const,
      poster_url: "https://image.tmdb.org/t/p/w500/first.jpg",
    };

    const { rerender } = render(<Poster item={baseItem} />);
    const img = screen.getByRole("img", { name: "Test Película" });
    expect(img).toHaveAttribute("referrerPolicy", "no-referrer");

    fireEvent.error(img);
    expect(screen.queryByRole("img", { name: "Test Película" })).not.toBeInTheDocument();

    rerender(
      <Poster
        item={{
          ...baseItem,
          poster_url: "https://image.tmdb.org/t/p/w500/second.jpg",
        }}
      />
    );
    expect(screen.getByRole("img", { name: "Test Película" })).toHaveAttribute(
      "src",
      "https://image.tmdb.org/t/p/w500/second.jpg"
    );
  });
});

describe("Top5Results", () => {
  it("renders recommended title, inline MX platform labels, and per-person explanations", () => {
    const duplicateNamesData: RecommendResponse = {
      ...MOCK_RECOMMEND_RESPONSE,
      recommendations: [
        {
          ...MOCK_RECOMMEND_RESPONSE.recommendations[0],
          explanations: [
            ...MOCK_RECOMMEND_RESPONSE.recommendations[0].explanations,
            {
              participant_name: "Ana",
              match_score: 82.0,
              closest_favorite_title: "Dune",
              shared_genres: ["Ciencia ficción"],
              reason: "Afín a 'Dune' por Ciencia ficción.",
            },
          ],
        },
      ],
    };

    render(<Top5Results data={duplicateNamesData} selectedPlatforms={["prime", "netflix"]} />);
    expect(screen.getByRole("heading", { name: /La Llegada \(Arrival\)/i })).toBeInTheDocument();
    expect(screen.getByText("12 opciones evaluadas")).toBeInTheDocument();
    expect(screen.getByText("88.5%")).toBeInTheDocument();
    expect(screen.getAllByText("Prime Video").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Afín a 'Interestelar'/i)).toBeInTheDocument();
    expect(screen.getByText(/Afín a 'Dune'/i)).toBeInTheDocument();
  });

  it("renders min/ep for tv recommendations and min for movies", () => {
    const tvAndMovieData: RecommendResponse = {
      ...MOCK_RECOMMEND_RESPONSE,
      recommendations: [
        MOCK_RECOMMEND_RESPONSE.recommendations[0],
        {
          ...MOCK_RECOMMEND_RESPONSE.recommendations[0],
          item: {
            ...MOCK_TITLES[2],
            id: "tv:95396",
            tmdb_id: 95396,
            title: "Severance",
            media_type: "tv",
            runtime_minutes: 55,
          },
        },
      ],
    };

    render(<Top5Results data={tvAndMovieData} />);
    expect(screen.getByText("116 min")).toBeInTheDocument();
    expect(screen.getByText("55 min/ep")).toBeInTheDocument();
  });

  it("renders empty state when no recommendations satisfy group filters", () => {
    render(
      <Top5Results
        data={{
          mode: "demo",
          effective_max_runtime: 60,
          total_candidates_evaluated: 0,
          recommendations: [],
        }}
      />
    );
    expect(
      screen.getByText(/No encontramos títulos que cumplan todos los filtros del grupo/i)
    ).toBeInTheDocument();
  });
});

describe("TitleSearch edge cases", () => {
  it("renders empty search state and aborts stale in-flight requests on filter change", async () => {
    const signals: AbortSignal[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((_input: string | URL, init?: RequestInit) => {
        if (init?.signal) {
          signals.push(init.signal);
        }
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ mode: "demo", results: [] }),
        });
      })
    );

    const { rerender } = render(
      <TitleSearch
        selectedTitles={[]}
        onToggleTitle={() => {}}
        mediaTypeFilter="all"
        onChangeMediaType={() => {}}
      />
    );

    expect(
      await screen.findByText(/No encontramos títulos para esa búsqueda/i)
    ).toBeInTheDocument();
    expect(signals.length).toBeGreaterThanOrEqual(1);
    const firstSignal = signals[0];

    rerender(
      <TitleSearch
        selectedTitles={[]}
        onToggleTitle={() => {}}
        mediaTypeFilter="movie"
        onChangeMediaType={() => {}}
      />
    );

    await waitFor(() => {
      expect(firstSignal.aborted).toBe(true);
    });
  });
});
