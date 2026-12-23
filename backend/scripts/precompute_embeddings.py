"""Precompute float16 normalized embeddings for catalog.db to accelerate cold starts."""

from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path

import numpy as np

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.config import settings  # noqa: E402
from app.services.catalog_db import _load_cache  # noqa: E402
from app.services.embeddings import DEFAULT_PRECOMPUTED_PATH, title_to_document  # noqa: E402


def main() -> int:
    rows, _, _ = _load_cache()
    if not rows:
        print("No catalog rows found in catalog.db.", file=sys.stderr)
        return 1

    from sentence_transformers import SentenceTransformer

    model_name = settings.embedding_model
    print(f"Loading model '{model_name}' for {len(rows)} titles...")
    model = SentenceTransformer(model_name)

    ids = [row.item.id for row in rows]
    texts = [title_to_document(row.item) for row in rows]

    vectors = model.encode(
        texts,
        batch_size=64,
        normalize_embeddings=True,
        show_progress_bar=False,
    )
    vectors_f16 = np.asarray(vectors, dtype=np.float16)

    out_path = DEFAULT_PRECOMPUTED_PATH
    out_path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix="emb_", suffix=".npz", dir=str(out_path.parent))
    os.close(fd)
    try:
        np.savez_compressed(
            tmp_name,
            ids=np.asarray(ids, dtype=np.str_),
            vectors=vectors_f16,
            model_name=np.asarray(model_name),
        )
        os.replace(tmp_name, out_path)
    finally:
        if os.path.exists(tmp_name):
            os.remove(tmp_name)

    size_kb = out_path.stat().st_size / 1024
    print(
        f"Saved {len(ids)} embeddings (shape={vectors_f16.shape}, dtype={vectors_f16.dtype}) "
        f"to {out_path} ({size_kb:.1f} KB)."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
