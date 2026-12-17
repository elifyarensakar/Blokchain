from backend.core.block import Block
from backend.core.constants import GENESIS_PREV_HASH


def test_block_hash_changes_with_nonce():
    block = Block(
        height=0,
        prev_hash=GENESIS_PREV_HASH,
        merkle_root="a" * 64,
        timestamp=1765900000,
        difficulty=2,
        nonce=0,
    )
    h1 = block.compute_hash()
    block.nonce = 1
    h2 = block.compute_hash()
    assert h1 != h2
    assert len(h1) == 64


def test_block_to_dict_has_contract_fields():
    block = Block(
        height=1,
        prev_hash="0" * 64,
        merkle_root="b" * 64,
        timestamp=1765900010,
        difficulty=2,
    )
    block.hash = block.compute_hash()
    data = block.to_dict()
    assert set(data.keys()) == {
        "height",
        "hash",
        "prev_hash",
        "merkle_root",
        "timestamp",
        "difficulty",
        "nonce",
        "txs",
    }