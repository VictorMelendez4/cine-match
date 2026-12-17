from collections import OrderedDict
from collections.abc import Callable

import numpy as np

from app.config import settings
from app.models.schemas import TitleItem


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
    """Computes and caches normalized semantic embeddings with bounded LRU eviction."""

    def __init__(
        self,
        model_name: str | None = None,
        encoder_fn: Callable[[list[str]], np.ndarray] | None = None,
        max_cache_size: int = 2_000,
    ) -> None:
        self.model_name = model_name or settings.embedding_model
        self._encoder_fn = encoder_fn
        self.max_cache_size = max(1, max_cache_size)
        self._model = None
        self._cache: OrderedDict[str, np.ndarray] = OrderedDict()

    def _get_encoder(self) -> Callable[[list[str]], np.ndarray]:
        if self._encoder_fn is not None:
            return self._encoder_fn
        if self._model is None:
            from sentence_transformers import SentenceTransformer

            self._model = SentenceTransformer(self.model_name)

        def _encode(texts: list[str]) -> np.ndarray:
            return np.asarray(
                self._model.encode(texts, normalize_embeddings=True, show_progress_bar=False),
                dtype=np.float32,
            )

        return _encode

    def _put_cache(self, title_id: str, vec: np.ndarray) -> None:
        if title_id in self._cache:
            self._cache.move_to_end(title_id)
            self._cache[title_id] = vec
            return
        if len(self._cache) >= self.max_cache_size:
            self._cache.popitem(last=False)
        self._cache[title_id] = vec

    def embed_titles(self, items: list[TitleItem]) -> dict[str, np.ndarray]:
        """Return a mapping of title ID -> L2-normalized embedding vector."""
        results: dict[str, np.ndarray] = {}
        missing: list[TitleItem] = []
        seen_missing: set[str] = set()

        for item in items:
            cached = self._cache.get(item.id)
            if cached is not None:
                self._cache.move_to_end(item.id)
                results[item.id] = cached
            elif item.id not in seen_missing:
                missing.append(item)
                seen_missing.add(item.id)

        if missing:
            texts = [title_to_document(item) for item in missing]
            encoder = self._get_encoder()
            vectors = encoder(texts)
            for item, vec in zip(missing, vectors, strict=True):
                normalized = normalize_vector(np.asarray(vec, dtype=np.float32))
                self._put_cache(item.id, normalized)
                results[item.id] = normalized

        return results

    @staticmethod
    def cosine_similarity(vec_a: np.ndarray, vec_b: np.ndarray) -> float:
        """Compute cosine similarity between two L2-normalized vectors."""
        sim = float(np.dot(vec_a, vec_b))
        return max(-1.0, min(1.0, sim))
