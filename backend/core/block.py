from dataclasses import dataclass, field
from typing import Any

from backend.core.hashing import hash_object
from backend.core.transaction import Transaction


@dataclass
class Block:
    height: int
    prev_hash: str
    merkle_root: str
    timestamp: int
    difficulty: int
    nonce: int = 0
    txs: list[Any] = field(default_factory=list)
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
        serialized_txs = [
            tx.to_dict() if hasattr(tx, "to_dict") else tx for tx in self.txs
        ]
        return {
            "height": self.height,
            "hash": self.hash,
            "prev_hash": self.prev_hash,
            "merkle_root": self.merkle_root,
            "timestamp": self.timestamp,
            "difficulty": self.difficulty,
            "nonce": self.nonce,
            "txs": serialized_txs,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "Block":
        """Sözlükten (JSON) Block nesnesi oluşturur (P2P blok kabulü için)."""
        parsed_txs = [
            Transaction.from_dict(tx)
            if isinstance(tx, dict) and "inputs" in tx and "outputs" in tx
            else tx
            for tx in data.get("txs", [])
        ]
        return cls(
            height=data["height"],
            prev_hash=data["prev_hash"],
            merkle_root=data["merkle_root"],
            timestamp=data["timestamp"],
            difficulty=data["difficulty"],
            nonce=data.get("nonce", 0),
            txs=parsed_txs,
            hash=data.get("hash", ""),
        )