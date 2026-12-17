class BlockchainError(Exception):
    """Tüm çekirdek blokzincir hatalarının temel sınıfı."""


class InvalidSignature(BlockchainError):
    """İşlem imzası doğrulanamadığında fırlatılır."""


class DoubleSpend(BlockchainError):
    """Aynı UTXO (banknot) ikinci kez harcanmaya çalışıldığında fırlatılır."""


class UnknownUtxo(BlockchainError):
    """Harcanmak istenen UTXO havuzda bulunamadığında fırlatılır."""


class InvalidBlock(BlockchainError):
    """Blok yapısı, zorluk hedefi, önceki hash veya Merkle kökü geçersizse fırlatılır """