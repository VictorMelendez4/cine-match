# CineMatch MX 🎬🇲🇽

> **Recomendador grupal de películas y series adaptado al catálogo de streaming en México** | **Group movie & series recommender tailored to the Mexican streaming catalog**

[![Python](https://img.shields.io/badge/Python-3.12+-blue.svg)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.115+-009688.svg)](https://fastapi.tiangolo.com/)
[![React](https://img.shields.io/badge/React-19-61DAFB.svg)](https://react.dev/)
[![License: MIT](https://img.shields.io/badge/License-MIT-amber.svg)](LICENSE)

[🇪🇸 Español](#-español) · [🇺🇸 English](#-english)

---

## 🇪🇸 Español

### ¿Qué es CineMatch MX?
CineMatch resuelve el clásico problema de *"¿qué vemos hoy?"* cuando hay de **2 a 5 personas** con gustos distintos. Cada integrante elige **2–3 títulos que ama**, indica los **géneros que quiere evitar** y su **duración máxima**. El motor combina sus perfiles mediante **embeddings vectoriales** y propone el **Top 5** que mejor satisface a todo el grupo, filtrado automáticamente por las plataformas disponibles en **México**.

### Características principales
- **Sesión grupal (2 a 5 personas):** Perfiles individuales con 2–3 títulos favoritos, exclusión de géneros y límite de duración (se aplica automáticamente el límite más estricto del grupo).
- **Similitud vectorial con equidad (*Fairness-Aware*):** Usa el modelo multilingüe gratuito `paraphrase-multilingual-MiniLM-L12-v2` (`sentence-transformers`) + similitud coseno con NumPy, combinando promedio y satisfacción mínima del grupo (`0.7 * promedio + 0.3 * mínimo`) para que nadie quede fuera.
- **Explicabilidad por persona:** Muestra el % de compatibilidad grupal, el % individual y una explicación personalizada de por qué le gustará a cada integrante.
- **Catálogo de Streaming en México (`watch_region=MX`):** Filtra automáticamente por **Netflix, Amazon Prime Video, Max, Disney+ y Apple TV**.
- **TMDB API + Modo Demo Offline:** Funciona de inmediato sin API key gracias al catálogo curado offline (`mx_demo_catalog.json`), o en vivo conectando tu API key gratuita de [TMDB](https://www.themoviedb.org/settings/api).

### Stack Tecnológico
- **Backend:** Python 3.12, FastAPI, Pydantic v2, `sentence-transformers`, NumPy, HTTPX.
- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons.
- **Calidad:** `pytest`, `ruff`, `vitest`, `eslint`.

### Instalación y Ejecución Local (Sin Docker)

#### 1. Clonar el repositorio
```bash
git clone https://github.com/VictorMelendez4/cine-match.git
cd cine-match
cp .env.example .env   # Opcional: agrega tu TMDB_API_KEY en .env
```

#### 2. Backend (FastAPI)
```bash
cd backend
python -m venv .venv
# Linux/macOS:
source .venv/bin/activate
# Windows PowerShell:
# .\.venv\Scripts\Activate.ps1

pip install -e ".[dev]"
uvicorn app.main:app --reload --port 8000
```

#### 3. Frontend (Vite + React)
En otra terminal:
```bash
cd frontend
npm install
npm run dev
```
Abre **http://localhost:5173** en tu navegador.

#### Arranque rápido en un solo paso
- **Linux/macOS:** `./scripts/dev.sh`
- **Windows PowerShell:** `.\scripts\dev.ps1`

### Pruebas y Linters
```bash
# Backend
cd backend
pytest
ruff check .

# Frontend
cd frontend
npm test
npm run lint
npm run build
```

---

## 🇺🇸 English

### What is CineMatch MX?
CineMatch solves the classic *"what should we watch tonight?"* dilemma for groups of **2 to 5 people**. Each participant picks **2–3 titles they love**, **genres to avoid**, and a **maximum runtime**. The engine combines their taste profiles using **vector embeddings** and recommends the **Top 5** movies or series that best satisfy the entire group, automatically filtered by streaming availability in **Mexico**.

### Key Features
- **Group Session (2–5 people):** Individual profiles with 2–3 favorite titles, avoided genres, and max runtime (strictest group limit is enforced automatically).
- **Fairness-Aware Vector Similarity:** Powered by the free multilingual `paraphrase-multilingual-MiniLM-L12-v2` model (`sentence-transformers`) and NumPy cosine similarity, blending group average and worst-case member satisfaction (`0.7 * mean + 0.3 * min`).
- **Per-Person Explanations:** Displays overall group match %, individual match %, and a tailored explanation of why each member will enjoy every Top 5 pick.
- **Mexico Streaming Catalog (`watch_region=MX`):** Filters automatically across **Netflix, Amazon Prime Video, Max, Disney+, and Apple TV**.
- **TMDB API + Offline Demo Mode:** Works out-of-the-box with zero API keys using a curated offline Mexico catalog (`mx_demo_catalog.json`), or live using a free [TMDB](https://www.themoviedb.org/settings/api) API key.

### Tech Stack
- **Backend:** Python 3.12, FastAPI, Pydantic v2, `sentence-transformers`, NumPy, HTTPX.
- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons.
- **Quality:** `pytest`, `ruff`, `vitest`, `eslint`.

### Local Setup & Run (No Docker)

#### 1. Clone the repository
```bash
git clone https://github.com/VictorMelendez4/cine-match.git
cd cine-match
cp .env.example .env   # Optional: add your TMDB_API_KEY in .env
```

#### 2. Backend (FastAPI)
```bash
cd backend
python -m venv .venv
# Linux/macOS:
source .venv/bin/activate
# Windows PowerShell:
# .\.venv\Scripts\Activate.ps1

pip install -e ".[dev]"
uvicorn app.main:app --reload --port 8000
```

#### 3. Frontend (Vite + React)
In a separate terminal:
```bash
cd frontend
npm install
npm run dev
```
Open **http://localhost:5173** in your browser.

#### One-step dev launcher
- **Linux/macOS:** `./scripts/dev.sh`
- **Windows PowerShell:** `.\scripts\dev.ps1`

### Tests & Linters
```bash
# Backend
cd backend
pytest
ruff check .

# Frontend
cd frontend
npm test
npm run lint
npm run build
```
