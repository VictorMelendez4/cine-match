import asyncio
import threading
from collections import OrderedDict
from collections.abc import Callable
from pathlib import Path

import numpy as np

from app.config import settings
from app.models.schemas import TitleItem

DEFAULT_PRECOMPUTED_PATH = Path(__file__).resolve().parent.parent / "data" / "catalog_embeddings.npz"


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
        except (OSError, ValueError, KeyError):
            self._precomputed_vectors = None
            self._precomputed_index = {}

    @property
    def precomputed_count(self) -> int:
        return len(self._precomputed_index)

    def _get_encoder(self) -> Callable[[list[str]], np.ndarray]:
        if self._encoder_fn is not None:
            return self._encoder_fn
        with self._model_lock:
            if self._model is None:
                from sentence_transformers import SentenceTransformer

                self._model = SentenceTransformer(self.model_name)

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
            texts = [title_to_document(item) for item in missing]
            vectors = encoder(texts)
            with self._lock:
                for item, vec in zip(missing, vectors, strict=True):
                    normalized = normalize_vector(np.asarray(vec, dtype=np.float32))
                    self._put_cache_locked(item.id, normalized)
                    results[item.id] = normalized

        return results

    def embed_text(self, text: str) -> np.ndarray:
        """Return a cached L2-normalized embedding vector for an arbitrary anchor text."""
        with self._lock:
            cached = self._text_cache.get(text)
            if cached is not None:
                self._text_cache.move_to_end(text)
                return cached

        encoder = self._get_encoder()
        vec = normalize_vector(np.asarray(encoder([text])[0], dtype=np.float32))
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
