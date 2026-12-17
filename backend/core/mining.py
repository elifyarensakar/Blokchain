from backend.core.block import Block
from backend.core.constants import DIFFICULTY_ADJUST_INTERVAL, TARGET_BLOCK_TIME


def is_valid_pow(block_hash: str, difficulty: int) -> bool:
    """Hash'in hedef zorluk kadar '0' karakteri ile başlayıp başlamadığını kontrol eder."""
    return block_hash.startswith("0" * difficulty)


def mine_block(block: Block) -> Block:
    """Blok hash'i zorluk hedefini sağlayana kadar nonce değerini artırıp dener."""
    target_prefix = "0" * block.difficulty
    block.nonce = 0
    while True:
        candidate = block.compute_hash()
        if candidate.startswith(target_prefix):
            block.hash = candidate
            return block
        block.nonce += 1


def adjust_difficulty(
    current_difficulty: int,
    elapsed_seconds: int,
    interval: int = DIFFICULTY_ADJUST_INTERVAL,
    target_block_time: int = TARGET_BLOCK_TIME,
) -> int:
    """Son aralıktaki üretim süresine göre yeni zorluk seviyesini hesaplar."""
    expected_time = interval * target_block_time
    if elapsed_seconds < expected_time / 2:
        return current_difficulty + 1
    if elapsed_seconds > expected_time * 2 and current_difficulty > 1:
        return current_difficulty - 1
    return current_difficulty