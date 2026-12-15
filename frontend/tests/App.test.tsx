import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import App from "../src/App";
import { Top5Results } from "../src/components/Top5Results";
import type { RecommendResponse } from "../src/types";

vi.stubGlobal(
  "fetch",
  vi.fn(() =>
    Promise.resolve({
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
    })
  )
);

describe("App", () => {
  it("renders CineMatch MX header and allows adding up to 5 participants", () => {
    render(<App />);
    expect(screen.getByText(/CineMatch/i)).toBeInTheDocument();
    expect(screen.getByText(/Integrantes de la sesión \(2\/5\)/i)).toBeInTheDocument();

    const addBtn = screen.getByRole("button", { name: /Agregar persona/i });
    fireEvent.click(addBtn);
    expect(screen.getByText(/Integrantes de la sesión \(3\/5\)/i)).toBeInTheDocument();
  });

  it("shows validation alert when trying to recommend without 2 favorite titles", () => {
    render(<App />);
    const submitBtn = screen.getByRole("button", {
      name: /Encontrar Top 5 para el Grupo/i,
    });
    fireEvent.click(submitBtn);
    expect(
      screen.getByText(/Cada integrante debe tener nombre y entre 2 y 3 títulos favoritos/i)
    ).toBeInTheDocument();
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
    expect(screen.getByText(/La Llegada \(Arrival\)/i)).toBeInTheDocument();
    expect(screen.getByText("88.5%")).toBeInTheDocument();
    expect(screen.getByText("Prime Video")).toBeInTheDocument();
    expect(screen.getByText(/Afín a 'Interestelar'/i)).toBeInTheDocument();
  });
});
