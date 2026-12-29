import asyncio
import hashlib
import re
import threading
from collections import OrderedDict
from collections.abc import Callable
from pathlib import Path

import numpy as np

from app.config import settings
from app.models.schemas import TitleItem

DEFAULT_PRECOMPUTED_PATH = Path(__file__).resolve().parent.parent / "data" / "catalog_embeddings.npz"
_DEFAULT_EMBEDDING_DIM = 384
_TOKEN_RE = re.compile(r"[\w]+", re.UNICODE)

_FALLBACK_GENRE_SYNONYMS: dict[str, tuple[str, ...]] = {
    "comedia": ("ligera", "divertida", "reír", "reir", "humor", "alegre", "comedy"),
    "aventura": ("épica", "epica", "grandiosa", "aventura", "viaje", "adventure"),
    "acción": ("épica", "epica", "intensa", "acción", "accion", "adrenalina", "action"),
    "ciencia ficción": ("ciencia ficción", "sci-fi", "futuro", "espacio", "épica", "epica"),
    "fantasía": ("fantasía", "fantasia", "mágica", "épica", "epica"),
    "thriller": ("tensa", "intensa", "suspenso", "suspense", "tensión", "tension", "thriller"),
    "suspense": ("tensa", "suspenso", "suspense", "misterio", "intriga"),
    "misterio": ("misterio", "intriga", "pensar", "enigma"),
    "terror": ("terror", "miedo", "horror", "oscura"),
    "crimen": ("crimen", "crime", "tensa", "oscura", "policial"),
    "drama": ("drama", "pensar", "profunda", "reflexiva", "emotiva", "humana"),
    "historia": ("historia", "época", "epoca", "clásico", "clasico", "nostalgia"),
    "animación": ("animación", "animacion", "familia", "ligera", "juventud"),
    "familia": ("familia", "familiar", "clásico", "nostalgia", "recuerdos"),
    "romance": ("romance", "romántica", "romantica", "amor", "ligera", "nostalgia"),
    "música": ("música", "musica", "musical", "nostalgia", "clásica"),
    "documental": ("documental", "pensar", "reflexiva", "historia"),
}


def _hash_text_vector(text: str, dim: int) -> np.ndarray:
    """Deterministic pure-NumPy hashed token/trigram embedding (no ML deps required)."""
    vec = np.zeros(dim, dtype=np.float32)
    tokens = [t.lower() for t in _TOKEN_RE.findall(text)]
    if not tokens:
        return vec
    features: list[str] = list(tokens)
    for tok in tokens[:48]:
        if len(tok) >= 4:
            for i in range(len(tok) - 2):
                features.append(tok[i : i + 3])
    for feat in features:
        digest = hashlib.sha256(feat.encode("utf-8")).digest()
        idx = int.from_bytes(digest[:4], "little") % dim
        sign = 1.0 if (digest[4] & 1) == 0 else -1.0
        vec[idx] += sign
    return normalize_vector(vec)


def title_to_document(item: TitleItem) -> str:
    """Convert a TitleItem into a rich semantic text representation for embedding."""
    media_label = "Película" if item.media_type == "movie" else "Serie"
    genres_str = ", ".join(item.genres)
    keywords_str = ", ".join(item.keywords)
    decade = (item.year // 10) * 10
    parts = [
        f"{item.title} ({item.original_title})" if item.original_title else item.title,
        f"Tipo: {media_label}",
        f"Década: {decade}s",
        f"Géneros: {genres_str}",
    ]
    if item.director:
        parts.append(f"Director: {item.director}")
    if item.cast:
        parts.append(f"Reparto: {', '.join(item.cast[:4])}")
    if item.mood_tags:
        parts.append(f"Vibra: {', '.join(item.mood_tags)}")
    if item.original_language:
        parts.append(f"Idioma original: {item.original_language}")
    if keywords_str:
        parts.append(f"Temas: {keywords_str}")
    if item.overview:
        parts.append(f"Sinopsis: {item.overview}")
    return " | ".join(parts)


def normalize_vector(vec: np.ndarray) -> np.ndarray:
    """Return L2-normalized vector (or zero vector if norm is 0)."""
    norm = float(np.linalg.norm(vec))
    if norm == 0.0:
        return vec
    return vec / norm


class EmbeddingEngine:
    """Thread-safe semantic embedding engine with bounded LRU caching."""

    def __init__(
        self,
        model_name: str | None = None,
        encoder_fn: Callable[[list[str]], np.ndarray] | None = None,
        max_cache_size: int = 4_096,
        precomputed_path: Path | None = DEFAULT_PRECOMPUTED_PATH,
    ) -> None:
        self.model_name = model_name or settings.embedding_model
        self._encoder_fn = encoder_fn
        self.max_cache_size = max(1, max_cache_size)
        self._lock = threading.Lock()
        self._model_lock = threading.Lock()
        self._model = None
        self._encoder_unavailable = False
        self._embedding_dim = _DEFAULT_EMBEDDING_DIM
        self._genre_centroids: dict[str, np.ndarray] | None = None
        self._media_centroids: dict[str, np.ndarray] | None = None
        self._global_centroid: np.ndarray | None = None
        self._cache: OrderedDict[str, np.ndarray] = OrderedDict()
        self._text_cache: OrderedDict[str, np.ndarray] = OrderedDict()
        self._precomputed_vectors: np.ndarray | None = None
        self._precomputed_index: dict[str, int] = {}
        if encoder_fn is None and precomputed_path is not None:
            self._load_precomputed(precomputed_path)

    def _load_precomputed(self, path: Path) -> None:
        if not path.is_file():
            return
        try:
            with np.load(path, allow_pickle=False) as data:
                if not all(k in data for k in ("ids", "vectors", "model_name")):
                    return
                stored_model = str(data["model_name"].item())
                if stored_model != self.model_name:
                    return
                ids = data["ids"]
                vectors = np.asarray(data["vectors"], dtype=np.float16)
                if vectors.ndim != 2 or len(ids) != vectors.shape[0]:
                    return
                self._precomputed_vectors = vectors
                self._precomputed_index = {str(tid): idx for idx, tid in enumerate(ids.tolist())}
                if vectors.shape[1] > 0:
                    self._embedding_dim = int(vectors.shape[1])
        except (OSError, ValueError, KeyError):
            self._precomputed_vectors = None
            self._precomputed_index = {}

    def _ensure_metadata_centroids_locked(self) -> None:
        if self._genre_centroids is not None:
            return
        genre_buckets: dict[str, list[np.ndarray]] = {}
        media_buckets: dict[str, list[np.ndarray]] = {}
        all_vecs: list[np.ndarray] = []

        if self._precomputed_vectors is not None and self._precomputed_index:
            items: list[TitleItem] = []
            try:
                from app.services import catalog_db

                if catalog_db.catalog_db_available():
                    _, by_id, _ = catalog_db._load_cache()
                    items = list(by_id.values())
            except Exception:
                items = []
            if not items:
                try:
                    from app.services.demo_catalog import get_all_demo_titles

                    items = get_all_demo_titles()
                except Exception:
                    items = []

            for item in items:
                idx = self._precomputed_index.get(item.id)
                if idx is None:
                    continue
                vec = normalize_vector(self._precomputed_vectors[idx].astype(np.float32))
                all_vecs.append(vec)
                media_buckets.setdefault(item.media_type, []).append(vec)
                for genre in item.genres:
                    key = genre.strip().lower()
                    if key:
                        genre_buckets.setdefault(key, []).append(vec)

        self._genre_centroids = {
            k: normalize_vector(np.mean(np.stack(vs, axis=0), axis=0))
            for k, vs in genre_buckets.items()
            if vs
        }
        self._media_centroids = {
            k: normalize_vector(np.mean(np.stack(vs, axis=0), axis=0))
            for k, vs in media_buckets.items()
            if vs
        }
        self._global_centroid = (
            normalize_vector(np.mean(np.stack(all_vecs, axis=0), axis=0))
            if all_vecs
            else None
        )

    def _fallback_embed_title(self, item: TitleItem) -> np.ndarray:
        """Project a title into the precomputed MiniLM space using metadata centroids."""
        with self._lock:
            self._ensure_metadata_centroids_locked()
            genre_centroids = self._genre_centroids or {}
            media_centroids = self._media_centroids or {}
            global_centroid = self._global_centroid
            dim = self._embedding_dim

        parts: list[np.ndarray] = []
        weights: list[float] = []
        for genre in item.genres:
            c = genre_centroids.get(genre.strip().lower())
            if c is not None:
                parts.append(c)
                weights.append(1.0)
        media_c = media_centroids.get(item.media_type)
        if media_c is not None:
            parts.append(media_c)
            weights.append(0.35)
        if not parts and global_centroid is not None:
            parts.append(global_centroid)
            weights.append(1.0)

        hashed = _hash_text_vector(title_to_document(item), dim)
        if not parts:
            return hashed
        weighted = np.average(np.stack(parts, axis=0), axis=0, weights=weights).astype(np.float32)
        return normalize_vector(normalize_vector(weighted) + 0.08 * hashed)

    def _fallback_embed_text(self, text: str) -> np.ndarray:
        """Project an anchor query into the precomputed MiniLM space without ML deps."""
        with self._lock:
            self._ensure_metadata_centroids_locked()
            genre_centroids = self._genre_centroids or {}
            global_centroid = self._global_centroid
            dim = self._embedding_dim

        lower = text.lower()
        parts: list[np.ndarray] = []
        seen: set[str] = set()
        for genre_key, centroid in genre_centroids.items():
            if genre_key in lower and genre_key not in seen:
                parts.append(centroid)
                seen.add(genre_key)
        for genre_key, terms in _FALLBACK_GENRE_SYNONYMS.items():
            if genre_key in seen:
                continue
            centroid = genre_centroids.get(genre_key)
            if centroid is not None and any(term in lower for term in terms):
                parts.append(centroid)
                seen.add(genre_key)

        hashed = _hash_text_vector(text, dim)
        if not parts:
            if global_centroid is not None:
                return normalize_vector(0.5 * global_centroid + 0.5 * hashed)
            return hashed
        mean_vec = normalize_vector(np.mean(np.stack(parts, axis=0), axis=0).astype(np.float32))
        return normalize_vector(mean_vec + 0.10 * hashed)

    @property
    def precomputed_count(self) -> int:
        return len(self._precomputed_index)

    def _get_encoder(self) -> Callable[[list[str]], np.ndarray] | None:
        if self._encoder_fn is not None:
            return self._encoder_fn
        with self._model_lock:
            if self._encoder_unavailable:
                return None
            if self._model is None:
                try:
                    from sentence_transformers import SentenceTransformer

                    self._model = SentenceTransformer(self.model_name)
                except ImportError:
                    self._encoder_unavailable = True
                    return None

            model = self._model

        def _encode(texts: list[str]) -> np.ndarray:
            return np.asarray(
                model.encode(texts, normalize_embeddings=True, show_progress_bar=False),
                dtype=np.float32,
            )

        return _encode

    def _put_cache_locked(self, title_id: str, vec: np.ndarray) -> None:
        if title_id in self._cache:
            self._cache.move_to_end(title_id)
            self._cache[title_id] = vec
            return
        if len(self._cache) >= self.max_cache_size:
            self._cache.popitem(last=False)
        self._cache[title_id] = vec

    def embed_titles(self, items: list[TitleItem]) -> dict[str, np.ndarray]:
        """Return a mapping of title ID -> L2-normalized embedding vector (thread-safe)."""
        results: dict[str, np.ndarray] = {}
        missing: list[TitleItem] = []
        seen_missing: set[str] = set()

        with self._lock:
            for item in items:
                cached = self._cache.get(item.id)
                if cached is not None:
                    self._cache.move_to_end(item.id)
                    results[item.id] = cached
                elif (
                    self._precomputed_vectors is not None
                    and item.id in self._precomputed_index
                ):
                    idx = self._precomputed_index[item.id]
                    vec = normalize_vector(self._precomputed_vectors[idx].astype(np.float32))
                    self._put_cache_locked(item.id, vec)
                    results[item.id] = vec
                elif item.id not in seen_missing:
                    missing.append(item)
                    seen_missing.add(item.id)

        if missing:
            encoder = self._get_encoder()
            if encoder is not None:
                texts = [title_to_document(item) for item in missing]
                vectors = encoder(texts)
                with self._lock:
                    for item, vec in zip(missing, vectors, strict=True):
                        normalized = normalize_vector(np.asarray(vec, dtype=np.float32))
                        self._put_cache_locked(item.id, normalized)
                        results[item.id] = normalized
            else:
                fallback_pairs = [(item, self._fallback_embed_title(item)) for item in missing]
                with self._lock:
                    for item, vec in fallback_pairs:
                        self._put_cache_locked(item.id, vec)
                        results[item.id] = vec

        return results

    def embed_text(self, text: str) -> np.ndarray:
        """Return a cached L2-normalized embedding vector for an arbitrary anchor text."""
        with self._lock:
            cached = self._text_cache.get(text)
            if cached is not None:
                self._text_cache.move_to_end(text)
                return cached

        encoder = self._get_encoder()
        if encoder is not None:
            vec = normalize_vector(np.asarray(encoder([text])[0], dtype=np.float32))
        else:
            vec = self._fallback_embed_text(text)
        with self._lock:
            if text in self._text_cache:
                self._text_cache.move_to_end(text)
            elif len(self._text_cache) >= 64:
                self._text_cache.popitem(last=False)
            self._text_cache[text] = vec
        return vec

    async def aembed_titles(self, items: list[TitleItem]) -> dict[str, np.ndarray]:
        """Offload CPU-bound embedding computation to a worker thread."""
        return await asyncio.to_thread(self.embed_titles, items)

    async def aembed_text(self, text: str) -> np.ndarray:
        """Offload CPU-bound anchor embedding computation to a worker thread."""
        return await asyncio.to_thread(self.embed_text, text)

    @staticmethod
    def cosine_similarity(vec_a: np.ndarray, vec_b: np.ndarray) -> float:
        """Compute cosine similarity between two L2-normalized vectors."""
        sim = float(np.dot(vec_a, vec_b))
        return max(-1.0, min(1.0, sim))
