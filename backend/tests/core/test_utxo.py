import pytest

from backend.core.constants import BLOCK_REWARD
from backend.core.crypto import generate_keypair, public_key_to_address
from backend.core.errors import (
    BlockchainError,
    DoubleSpend,
    InvalidSignature,
    UnknownUtxo,
)
from backend.core.transaction import Transaction, TxInput, TxOutput
from backend.core.utxo import UTXOSet


def _make_wallet() -> tuple[str, str, str]:
    priv, pub = generate_keypair()
    return priv, pub, public_key_to_address(pub)


def test_coinbase_and_spend_with_change():
    priv_alice, _, alice_addr = _make_wallet()
    _, _, bob_addr = _make_wallet()

    pool = UTXOSet()
    cb = Transaction.create_coinbase(alice_addr, block_height=1)
    pool.apply_transaction(cb)

    assert pool.get_balance(alice_addr) == BLOCK_REWARD
    assert len(pool.get_utxos_by_address(alice_addr)) == 1

    # Ali 5000'lik banknottan 3000 Ayşe'ye, 1900 kendine para üstü yolluyor (100 fee)
    tx = Transaction(
        inputs=[TxInput(txid=cb.txid, vout=0)],
        outputs=[
            TxOutput(amount=3000, address=bob_addr),
            TxOutput(amount=1900, address=alice_addr),
        ],
    )
    tx.sign_all_inputs(priv_alice)
    fee = pool.apply_transaction(tx)

    assert fee == 100
    assert pool.is_spent(cb.txid, 0) is True
    assert pool.get_utxo(cb.txid, 0) is None
    assert pool.get_balance(bob_addr) == 3000
    assert pool.get_balance(alice_addr) == 1900


def test_double_spend_after_confirmation_and_in_mempool_and_same_tx():
    priv_alice, _, alice_addr = _make_wallet()
    _, _, bob_addr = _make_wallet()
    _, _, eve_addr = _make_wallet()

    pool = UTXOSet()
    cb = Transaction.create_coinbase(alice_addr, block_height=1)
    pool.apply_transaction(cb)

    # 1) Tek işlem içinde aynı UTXO'yu 2 kez kullanma -> DoubleSpend
    dup_tx = Transaction(
        inputs=[TxInput(txid=cb.txid, vout=0), TxInput(txid=cb.txid, vout=0)],
        outputs=[TxOutput(amount=6000, address=bob_addr)],
    )
    dup_tx.sign_all_inputs(priv_alice)
    with pytest.raises(DoubleSpend):
        pool.validate_transaction(dup_tx)

    # 2) Mempool'da zaten bekleyen UTXO'yu tekrar harcamaya çalışma -> DoubleSpend
    tx1 = Transaction(
        inputs=[TxInput(txid=cb.txid, vout=0)],
        outputs=[TxOutput(amount=5000, address=bob_addr)],
    )
    tx1.sign_all_inputs(priv_alice)
    tx2 = Transaction(
        inputs=[TxInput(txid=cb.txid, vout=0)],
        outputs=[TxOutput(amount=5000, address=eve_addr)],
    )
    tx2.sign_all_inputs(priv_alice)

    with pytest.raises(DoubleSpend):
        pool.validate_transaction(tx2, pending_spent={(cb.txid, 0)})

    # 3) Onaylanıp harcanmış UTXO'yu tekrar harcama -> DoubleSpend
    pool.apply_transaction(tx1)
    with pytest.raises(DoubleSpend):
        pool.apply_transaction(tx2)


def test_unknown_utxo_raises():
    priv_alice, _, _ = _make_wallet()
    _, _, bob_addr = _make_wallet()

    pool = UTXOSet()
    fake_tx = Transaction(
        inputs=[TxInput(txid="f" * 64, vout=0)],
        outputs=[TxOutput(amount=100, address=bob_addr)],
    )
    fake_tx.sign_all_inputs(priv_alice)

    with pytest.raises(UnknownUtxo):
        pool.apply_transaction(fake_tx)


def test_wrong_owner_signature_raises_invalid_signature():
    _, _, alice_addr = _make_wallet()
    priv_eve, _, eve_addr = _make_wallet()

    pool = UTXOSet()
    cb = Transaction.create_coinbase(alice_addr, block_height=1)
    pool.apply_transaction(cb)

    # Saldırgan (Eve), Ali'nin banknotunu kendi anahtarıyla imzalayıp kendine yollamaya çalışıyor!
    steal_tx = Transaction(
        inputs=[TxInput(txid=cb.txid, vout=0)],
        outputs=[TxOutput(amount=5000, address=eve_addr)],
    )
    steal_tx.sign_all_inputs(priv_eve)

    # İmza Eve'in public key'i için matematiksel olarak geçerli olsa da
    # Eve'in adresi Ali'nin UTXO adresiyle uyuşmadığı için InvalidSignature fırlatmalı!
    assert steal_tx.verify_signatures() is True
    with pytest.raises(InvalidSignature):
        pool.apply_transaction(steal_tx)


def test_insufficient_funds_and_atomic_block_rollback():
    priv_alice, _, alice_addr = _make_wallet()
    _, _, bob_addr = _make_wallet()

    pool = UTXOSet()
    cb1 = Transaction.create_coinbase(alice_addr, block_height=1)
    pool.apply_transaction(cb1)

    # 5000'lik banknottan 6000 harcamaya çalışma -> BlockchainError (havuz bozulmamalı)
    overspend = Transaction(
        inputs=[TxInput(txid=cb1.txid, vout=0)],
        outputs=[TxOutput(amount=6000, address=bob_addr)],
    )
    overspend.sign_all_inputs(priv_alice)
    with pytest.raises(BlockchainError):
        pool.apply_transaction(overspend)
    assert pool.get_balance(alice_addr) == BLOCK_REWARD

    # Atomik blok uygulaması: 1. işlem (cb2) geçerli, 2. işlem (overspend) bozuk ->
    # Hiçbiri uygulanmamalı, havuz eski hâlinde kalmalı!
    cb2 = Transaction.create_coinbase(bob_addr, block_height=2)
    with pytest.raises(BlockchainError):
        pool.apply_block_transactions([cb2, overspend])
    assert pool.get_balance(bob_addr) == 0
    assert pool.get_balance(alice_addr) == BLOCK_REWARD
