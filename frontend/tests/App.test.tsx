import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import App from "../src/App";
import { Top5Results } from "../src/components/Top5Results";
import type { RecommendResponse } from "../src/types";

vi.stubGlobal(
  "fetch",
  vi.fn((input: string | URL) => {
    const url = String(input);
    if (url.includes("/api/search")) {
      return Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve({
            mode: "demo",
            results: [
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
                rating: 8.4,
                poster_url: "",
                platforms_mx: ["max", "prime"],
              },
            ],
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
          },
          mode: "demo",
          total_demo_titles: 35,
        }),
    });
  })
);

describe("App", () => {
  it("renders tabbed participant bar and allows adding participants up to 5", async () => {
    render(<App />);
    expect(screen.getByText(/CineMatch/i)).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Persona 1/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Persona 2/i })).toBeInTheDocument();

    const addBtn = screen.getByRole("button", { name: /Agregar persona/i });
    fireEvent.click(addBtn);

    await waitFor(() => {
      expect(screen.getByRole("tab", { name: /Persona 3/i })).toBeInTheDocument();
    });
  });

  it("shows validation alert when clicking Ver Top 5 without 2 favorite titles", async () => {
    render(<App />);
    const submitBtn = screen.getByRole("button", { name: /Ver Top 5/i });
    fireEvent.click(submitBtn);
    expect(
      await screen.findByText(/Cada integrante necesita nombre y al menos 2 títulos elegidos/i)
    ).toBeInTheDocument();
  });

  it("expands optional filters on demand and selects a poster from grid", async () => {
    render(<App />);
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
});

describe("Top5Results", () => {
  it("renders recommended title, MX platform badge, and per-person explanations", () => {
    const mockData: RecommendResponse = {
      mode: "demo",
      effective_max_runtime: 140,
      total_candidates_evaluated: 12,
      recommendations: [
        {
          group_score: 88.5,
          min_person_score: 84.0,
          item: {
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
            rating: 7.9,
            poster_url: "",
            platforms_mx: ["prime", "netflix"],
          },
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

    render(<Top5Results data={mockData} />);
    expect(screen.getByRole("heading", { name: /La Llegada \(Arrival\)/i })).toBeInTheDocument();
    expect(screen.getByText("88.5%")).toBeInTheDocument();
    expect(screen.getByText("Prime Video")).toBeInTheDocument();
    expect(screen.getByText(/Afín a 'Interestelar'/i)).toBeInTheDocument();
  });
});
