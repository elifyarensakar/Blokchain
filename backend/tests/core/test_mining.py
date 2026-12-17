from backend.core.block import Block
from backend.core.constants import GENESIS_PREV_HASH
from backend.core.mining import adjust_difficulty, is_valid_pow, mine_block


def test_mine_block_satisfies_difficulty():
    block = Block(
        height=0,
        prev_hash=GENESIS_PREV_HASH,
        merkle_root="c" * 64,
        timestamp=1765900000,
        difficulty=3,
    )
    mined = mine_block(block)
    assert is_valid_pow(mined.hash, mined.difficulty)
    assert mined.hash == mined.compute_hash()


def test_adjust_difficulty():
    # Beklenen süre: 5 * 10 = 50 sn
    assert adjust_difficulty(3, elapsed_seconds=10) == 4   # Çok hızlı -> zorluk artar
    assert adjust_difficulty(3, elapsed_seconds=50) == 3   # Normal -> aynı kalır
    assert adjust_difficulty(3, elapsed_seconds=150) == 2  # Çok yavaş -> zorluk azalır
    assert adjust_difficulty(1, elapsed_seconds=150) == 1  # Zorluk 1'in altına inmez