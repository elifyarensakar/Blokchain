import pytest

from backend.core.hashing import sha256_text
from backend.core.merkle import (
    build_merkle_proof,
    compute_merkle_root,
    verify_merkle_proof,
)


def test_merkle_root_empty_and_single():
    assert compute_merkle_root([]) == sha256_text("")

    only_tx = sha256_text("coinbase-only")
    assert compute_merkle_root([only_tx]) == only_tx

    proof_data = build_merkle_proof([only_tx], only_tx)
    assert proof_data["merkle_root"] == only_tx
    assert proof_data["proof"] == []
    assert verify_merkle_proof(only_tx, proof_data["proof"], only_tx) is True


def test_merkle_root_even_and_odd():
    a, b, c, d = [sha256_text(x) for x in ("a", "b", "c", "d")]

    # Çift sayı: 4 yaprak
    expected_even = sha256_text(sha256_text(a + b) + sha256_text(c + d))
    assert compute_merkle_root([a, b, c, d]) == expected_even

    # Tek sayı: 3 yaprak -> c kendisiyle eşlenir
    expected_odd = sha256_text(sha256_text(a + b) + sha256_text(c + c))
    assert compute_merkle_root([a, b, c]) == expected_odd


def test_merkle_proof_valid_for_every_leaf_and_tampered():
    txids = [sha256_text(f"tx-{i}") for i in range(5)]
    root = compute_merkle_root(txids)

    # Tek sayılı blokta (son yaprak kopyalanır) her bir yaprak için kanıt geçerli olmalı
    for target in txids:
        result = build_merkle_proof(txids, target)
        assert result["txid"] == target
        assert result["merkle_root"] == root
        assert verify_merkle_proof(target, result["proof"], root) is True

    # Sahte/bozulmuş hash ile doğrulama başarısız olmalı
    target = txids[2]
    result = build_merkle_proof(txids, target)
    tampered_proof = [dict(step) for step in result["proof"]]
    tampered_proof[0]["hash"] = sha256_text("sahte")
    assert verify_merkle_proof(target, tampered_proof, root) is False

    # Geçersiz yön ("position") veya eksik anahtar False dönmeli
    bad_pos = [{"hash": sha256_text("x"), "position": "middle"}]
    assert verify_merkle_proof(target, bad_pos, root) is False
    assert verify_merkle_proof(target, [{"position": "left"}], root) is False


def test_merkle_proof_unknown_txid_raises():
    txids = [sha256_text("tx-0"), sha256_text("tx-1")]
    with pytest.raises(ValueError):
        build_merkle_proof(txids, sha256_text("yok"))
