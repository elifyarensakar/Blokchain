from dataclasses import dataclass, field
from typing import Any

from backend.core.hashing import hash_object


@dataclass
class Block:
    height: int
    prev_hash: str
    merkle_root: str
    timestamp: int
    difficulty: int
    nonce: int = 0
    txs: list[dict[str, Any]] = field(default_factory=list)
    hash: str = ""

    def header(self) -> dict[str, Any]:
        """Hash hesaplamasında kullanılan blok başlığı alanlarını döndürür."""
        return {
            "height": self.height,
            "prev_hash": self.prev_hash,
            "merkle_root": self.merkle_root,
            "timestamp": self.timestamp,
            "difficulty": self.difficulty,
            "nonce": self.nonce,
        }

    def compute_hash(self) -> str:
        """Blok başlığının kanonik SHA-256 özetini hesaplar."""
        return hash_object(self.header())

    def to_dict(self) -> dict[str, Any]:
        """Blok nesnesini API sözleşmesine uygun sözlüğe çevirir."""
        return {
            "height": self.height,
            "hash": self.hash,
            "prev_hash": self.prev_hash,
            "merkle_root": self.merkle_root,
            "timestamp": self.timestamp,
            "difficulty": self.difficulty,
            "nonce": self.nonce,
            "txs": self.txs,
        }