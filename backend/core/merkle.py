from typing import Any

from backend.core.hashing import sha256_text


def _hash_pair(left: str, right: str) -> str:
    """İki komşu hash'i birleştirip SHA-256 özetini döndürür."""
    return sha256_text(left + right)


def compute_merkle_root(txids: list[str]) -> str:
    """Verilen işlem kimliklerinden (txid) Merkle kök hash'ini hesaplar."""
    if not txids:
        return sha256_text("")

    level = list(txids)
    while len(level) > 1:
        if len(level) % 2 == 1:
            # Tek sayıda yaprak varsa son elemanı kendisiyle eşle (Bitcoin kuralı)
            level.append(level[-1])

        next_level: list[str] = []
        for i in range(0, len(level), 2):
            next_level.append(_hash_pair(level[i], level[i + 1]))
        level = next_level

    return level[0]


def build_merkle_proof(txids: list[str], target_txid: str) -> dict[str, Any]:
    """Hedef txid için Merkle kanıtını (komşu hash yolu ve kök hash) üretir."""
    if target_txid not in txids:
        raise ValueError(f"Transaction {target_txid} not found in block txids")

    index = txids.index(target_txid)
    level = list(txids)
    proof: list[dict[str, str]] = []

    while len(level) > 1:
        if len(level) % 2 == 1:
            level.append(level[-1])

        if index % 2 == 0:
            # Biz soldayız, komşumuz sağda
            sibling_hash = level[index + 1]
            proof.append({"hash": sibling_hash, "position": "right"})
        else:
            # Biz sağdayız, komşumuz solda
            sibling_hash = level[index - 1]
            proof.append({"hash": sibling_hash, "position": "left"})

        next_level: list[str] = []
        for i in range(0, len(level), 2):
            next_level.append(_hash_pair(level[i], level[i + 1]))
        level = next_level
        index //= 2

    return {
        "txid": target_txid,
        "merkle_root": level[0],
        "proof": proof,
    }


def verify_merkle_proof(
    txid: str, proof: list[dict[str, str]], merkle_root: str
) -> bool:
    """Verilen kanıt adımlarını kullanarak işlemin kök hash'e ulaşıp ulaşmadığını doğrular."""
    current = txid
    for step in proof:
        sibling = step.get("hash")
        position = step.get("position")
        if not isinstance(sibling, str):
            return False
        if position == "left":
            current = _hash_pair(sibling, current)
        elif position == "right":
            current = _hash_pair(current, sibling)
        else:
            return False
    return current == merkle_root