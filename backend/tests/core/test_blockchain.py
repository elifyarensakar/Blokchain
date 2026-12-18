import pytest

from backend.core import Blockchain
from backend.core.block import Block
from backend.core.constants import BLOCK_REWARD, GENESIS_PREV_HASH
from backend.core.crypto import generate_keypair, public_key_to_address
from backend.core.errors import DoubleSpend, InvalidBlock, InvalidSignature
from backend.core.transaction import Transaction, TxInput, TxOutput


def _make_wallet() -> tuple[str, str, str]:
    priv, pub = generate_keypair()
    return priv, pub, public_key_to_address(pub)


def test_genesis_block_is_deterministic_across_nodes():
    node1 = Blockchain(difficulty=2)
    node2 = Blockchain(difficulty=2)

    assert node1.height == 0
    assert node1.get_block(0).prev_hash == GENESIS_PREV_HASH
    # İki farklı P2P düğümü birebir aynı Genesis hash'i ile başlamalı
    assert node1.get_block(0).hash == node2.get_block(0).hash


def test_end_to_end_mine_transfer_utxo_and_merkle_proof():
    chain = Blockchain(difficulty=2)
    priv_alice, _, alice_addr = _make_wallet()
    _, _, bob_addr = _make_wallet()

    # 1. Ali blok 1'i kazar ve 5000 birim ödül alır
    block1 = chain.mine_block(alice_addr, timestamp=1700000010)
    assert chain.height == 1
    assert chain.get_balance(alice_addr) == BLOCK_REWARD
    alice_utxos = chain.get_utxos(alice_addr)
    assert len(alice_utxos) == 1

    # 2. Ali Ayşe'ye 3000 yollayıp 1900 para üstü alır (100 birim işlem ücreti)
    tx = Transaction(
        inputs=[TxInput(txid=alice_utxos[0]["txid"], vout=alice_utxos[0]["vout"])],
        outputs=[
            TxOutput(amount=3000, address=bob_addr),
            TxOutput(amount=1900, address=alice_addr),
        ],
    )
    tx.sign_all_inputs(priv_alice)
    chain.add_transaction(tx)

    # Mempool'dayken pending görünmeli
    assert len(chain.mempool) == 1
    assert chain.get_tx(tx.txid).txid == tx.txid
    assert chain.get_tx_status(tx.txid)["status"] == "pending"

    # 3. Blok 2'yi Ayşe kazar -> 5000 ödül + 100 işlem ücreti + 3000 transfer = 8100!
    block2 = chain.mine_block(bob_addr, timestamp=1700000020)
    assert chain.height == 2
    assert chain.mempool == []
    assert chain.get_balance(alice_addr) == 1900
    assert chain.get_balance(bob_addr) == 3000 + BLOCK_REWARD + 100
    assert chain.get_tx_status(tx.txid)["status"] == "confirmed"
    assert chain.get_tx_status(tx.txid)["block_height"] == 2

    # 4. SPV Merkle kanıtı üret ve doğrula
    proof_data = chain.get_merkle_proof(tx.txid)
    assert proof_data["merkle_root"] == block2.merkle_root
    assert (
        chain.verify_merkle_proof(
            tx.txid, proof_data["proof"], proof_data["merkle_root"]
        )
        is True
    )

    # Blok JSON sözleşmeye uygun serileşmeli
    block2_dict = block2.to_dict()
    assert isinstance(block2_dict["txs"][0], dict)
    assert block2_dict["txs"][1]["txid"] == tx.txid


def test_mempool_and_confirmed_double_spend_rejected():
    chain = Blockchain(difficulty=2)
    priv_alice, _, alice_addr = _make_wallet()
    _, _, bob_addr = _make_wallet()
    _, _, eve_addr = _make_wallet()

    chain.mine_block(alice_addr, timestamp=1700000010)
    utxo = chain.get_utxos(alice_addr)[0]

    tx_to_bob = Transaction(
        inputs=[TxInput(txid=utxo["txid"], vout=utxo["vout"])],
        outputs=[TxOutput(amount=5000, address=bob_addr)],
    )
    tx_to_bob.sign_all_inputs(priv_alice)

    tx_to_eve = Transaction(
        inputs=[TxInput(txid=utxo["txid"], vout=utxo["vout"])],
        outputs=[TxOutput(amount=5000, address=eve_addr)],
    )
    tx_to_eve.sign_all_inputs(priv_alice)

    # İlk işlem mempool'a kabul edilir, aynı UTXO'yu kullanan ikinci işlem reddedilir
    chain.add_transaction(tx_to_bob)
    with pytest.raises(DoubleSpend):
        chain.add_transaction(tx_to_eve)

    # Blok kazıldıktan sonra da aynı UTXO tekrar harcanamaz
    chain.mine_block(bob_addr, timestamp=1700000020)
    with pytest.raises(DoubleSpend):
        chain.add_transaction(tx_to_eve)


def test_p2p_add_block_valid_and_invalid_rejections():
    node1 = Blockchain(difficulty=2)
    node2 = Blockchain(difficulty=2)

    priv_alice, _, alice_addr = _make_wallet()
    _, _, bob_addr = _make_wallet()

    # Node 1'de kazılan blok, JSON olarak Node 2'ye gönderilip kabul edilmeli
    block1 = node1.mine_block(alice_addr, timestamp=1700000010)
    node2.add_block(block1.to_dict())
    assert node2.height == 1
    assert node2.get_balance(alice_addr) == BLOCK_REWARD

    # Sahte/kurcalanmış bloklar InvalidBlock ile reddedilmeli
    bad_block = node1.mine_block(bob_addr, timestamp=1700000020)

    # 1) Bozuk PoW hash
    tampered_hash = Block.from_dict(bad_block.to_dict())
    tampered_hash.hash = "f" * 64
    with pytest.raises(InvalidBlock):
        node2.add_block(tampered_hash)

    # 2) Yanlış prev_hash
    tampered_prev = Block.from_dict(bad_block.to_dict())
    tampered_prev.prev_hash = "1" * 64
    with pytest.raises(InvalidBlock):
        node2.add_block(tampered_prev)

    # 3) Yanlış Merkle kökü
    tampered_merkle = Block.from_dict(bad_block.to_dict())
    tampered_merkle.merkle_root = "2" * 64
    with pytest.raises(InvalidBlock):
        node2.add_block(tampered_merkle)

    # 4) Geçersiz imzalı işlem mempool'a giremez
    utxo = node2.get_utxos(alice_addr)[0]
    priv_eve, _, eve_addr = _make_wallet()
    steal_tx = Transaction(
        inputs=[TxInput(txid=utxo["txid"], vout=utxo["vout"])],
        outputs=[TxOutput(amount=5000, address=eve_addr)],
    )
    steal_tx.sign_all_inputs(priv_eve)
    with pytest.raises(InvalidSignature):
        node2.add_transaction(steal_tx)

    # Gerçek block2 ise sorunsuz kabul edilmeli
    node2.add_block(bad_block)
    assert node2.height == 2


def test_dynamic_difficulty_adjusts_after_five_blocks():
    chain = Blockchain(difficulty=2)
    _, _, miner = _make_wallet()

    # İlk 5 blok çok hızlı (her biri 1 saniyede) kazılıyor -> 6. blokta zorluk 2 -> 3 artmalı
    t = 1700000100
    for _ in range(5):
        chain.mine_block(miner, timestamp=t)
        t += 1

    block6 = chain.mine_block(miner, timestamp=t)
    assert block6.height == 6
    assert block6.difficulty == 3
    assert chain.difficulty == 3

    # Sonraki 5 blok çok yavaş (her biri 50 saniyede) kazılıyor -> 11. blokta zorluk 3 -> 2 inmeli
    for _ in range(4):
        t += 50
        chain.mine_block(miner, timestamp=t)

    t += 50
    block11 = chain.mine_block(miner, timestamp=t)
    assert block11.height == 11
    assert block11.difficulty == 2
    assert chain.difficulty == 2
