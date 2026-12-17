import hashlib
import json
from typing import Any


def sha256_bytes(data: bytes) -> str:
    """Ham bayt dizisinin küçük harfli 64 karakterlik SHA-256 hex özetini döndürür."""
    return hashlib.sha256(data).hexdigest()


def sha256_text(text: str) -> str:
    """UTF-8 metnin SHA-256 hex özetini döndürür."""
    return sha256_bytes(text.encode("utf-8"))


def canonical_json(obj: Any) -> str:
    """Nesneyi deterministik (anahtarları sıralı ve boşluksuz) JSON metnine çevirir."""
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def hash_object(obj: Any) -> str:
    """Herhangi bir JSON uyumlu Python nesnesinin kanonik SHA-256 özetini hesaplar."""
    return sha256_text(canonical_json(obj))