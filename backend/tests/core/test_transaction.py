import pytest

from backend.core.constants import BLOCK_REWARD
from backend.core.crypto import generate_keypair, public_key_to_address
from backend.core.transaction import Transaction, TxInput, TxOutput


def test_coinbase_transaction_and_uniqueness_across_heights():
    _, pub = generate_keypair()
    miner_addr = public_key_to_address(pub)

    cb1 = Transaction.create_coinbase(miner_addr, block_height=1)
    cb2 = Transaction.create_coinbase(miner_addr, block_height=2)

    assert cb1.is_coinbase() is True
    assert cb1.inputs == []
    assert len(cb1.outputs) == 1
    assert cb1.outputs[0].amount == BLOCK_REWARD
    assert cb1.outputs[0].address == miner_addr
    assert len(cb1.txid) == 64
    # Aynı madenci arka arkaya iki blok kazsa da txid'ler farklı olmalı
    assert cb1.txid != cb2.txid
    assert cb1.verify_signatures() is True


def test_txid_is_independent_of_signature_and_deterministic():
    priv, pub_alice = generate_keypair()
    _, pub_bob = generate_keypair()
    alice_addr = public_key_to_address(pub_alice)
    bob_addr = public_key_to_address(pub_bob)

    tx = Transaction(
        inputs=[TxInput(txid="1" * 64, vout=0)],
        outputs=[
            TxOutput(amount=3000, address=bob_addr),
            TxOutput(amount=2000, address=alice_addr),
        ],
    )
    txid_before_sign = tx.txid
    tx.sign_all_inputs(priv)

    # İmza eklendikten sonra txid değişmemeli (imzasız veriden hesaplanır)
    assert tx.txid == txid_before_sign
    assert tx.verify_signatures() is True


def test_tampering_output_invalidates_transaction():
    priv_alice, pub_alice = generate_keypair()
    _, pub_bob = generate_keypair()
    _, pub_eve = generate_keypair()

    tx = Transaction(
        inputs=[TxInput(txid="2" * 64, vout=0)],
        outputs=[
            TxOutput(amount=3000, address=public_key_to_address(pub_bob)),
            TxOutput(amount=2000, address=public_key_to_address(pub_alice)),
        ],
    )
    tx.sign_all_inputs(priv_alice)
    assert tx.verify_signatures() is True

    # Saldırgan alıcı adresini kendi adresiyle değiştirirse:
    tx.outputs[0].address = public_key_to_address(pub_eve)
    # 1) Eski txid artık yeni çıktı verisiyle uyuşmaz -> False
    assert tx.verify_signatures() is False

    # 2) Saldırgan txid'yi de yeniden hesaplasa, Ali'nin imzası yeni txid için tutmaz -> False
    tx.txid = tx.compute_txid()
    assert tx.verify_signatures() is False


def test_unsigned_transaction_fails_verification():
    _, pub_bob = generate_keypair()
    tx = Transaction(
        inputs=[TxInput(txid="3" * 64, vout=0)],
        outputs=[TxOutput(amount=1000, address=public_key_to_address(pub_bob))],
    )
    assert tx.verify_signatures() is False


def test_serialization_roundtrip_and_invalid_values():
    priv, pub_alice = generate_keypair()
    _, pub_bob = generate_keypair()
    tx = Transaction(
        inputs=[TxInput(txid="4" * 64, vout=1)],
        outputs=[TxOutput(amount=1500, address=public_key_to_address(pub_bob))],
    )
    tx.sign_all_inputs(priv)

    data = tx.to_dict()
    assert set(data.keys()) == {"txid", "inputs", "outputs"}
    restored = Transaction.from_dict(data)
    assert restored == tx
    assert restored.verify_signatures() is True

    # Ondalıklı, sıfır veya negatif miktarlar reddedilmeli
    with pytest.raises(ValueError):
        TxOutput(amount=10.5, address=public_key_to_address(pub_alice))  # type: ignore[arg-type]
    with pytest.raises(ValueError):
        TxOutput(amount=0, address=public_key_to_address(pub_alice))
    with pytest.raises(ValueError):
        TxOutput(amount=-50, address=public_key_to_address(pub_alice))
    with pytest.raises(ValueError):
        TxInput(txid="4" * 64, vout=-1)
