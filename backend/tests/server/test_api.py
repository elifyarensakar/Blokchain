from fastapi.testclient import TestClient

from backend.core import Blockchain
from backend.server.main import app


def _reset_app() -> TestClient:
    """Her testin temiz bir zincirle başlamasını sağlar."""
    app.state.blockchain = Blockchain()
    app.state.peers = set()
    return TestClient(app)


def test_get_chain_and_genesis_block():
    client = _reset_app()

    res = client.get("/chain")
    assert res.status_code == 200
    data = res.json()
    assert data["height"] == 0
    assert len(data["blocks"]) == 1

    res_block = client.get("/blocks/0")
    assert res_block.status_code == 200
    assert res_block.json()["height"] == 0

    # Olmayan blok 404 dönmeli
    assert client.get("/blocks/999").status_code == 404


def test_mine_utxos_and_merkle_proof():
    client = _reset_app()
    miner = "a" * 40

    # 1. Blok kaz
    res_mine = client.post("/mine", json={"miner_address": miner})
    assert res_mine.status_code == 200
    block = res_mine.json()
    assert block["height"] == 1
    txid = block["txs"][0]["txid"]

    # 2. Madencinin bakiyesi 5000 olmalı
    res_utxo = client.get(f"/address/{miner}/utxos")
    assert res_utxo.status_code == 200
    assert res_utxo.json()["balance"] == 5000

    # 3. Merkle kanıtı al ve doğrula
    res_proof = client.get(f"/proof/{txid}")
    assert res_proof.status_code == 200
    proof_payload = res_proof.json()

    res_verify = client.post("/verify-proof", json=proof_payload)
    assert res_verify.status_code == 200
    assert res_verify.json() == {"valid": True}

    # 4. Kök hash bozulursa doğrulama False dönmeli
    tampered = {**proof_payload, "merkle_root": "0" * 64}
    res_bad = client.post("/verify-proof", json=tampered)
    assert res_bad.status_code == 200
    assert res_bad.json() == {"valid": False}


def test_peers_and_mempool():
    client = _reset_app()

    assert client.get("/mempool").json()["count"] == 0

    res_add = client.post("/peers", json={"url": "http://localhost:8001/"})
    assert res_add.status_code == 200
    assert "http://localhost:8001" in res_add.json()["peers"]