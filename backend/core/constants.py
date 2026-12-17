COIN_UNIT = 100                  # 1 coin = 100 tam sayı birim (float kullanılmaz)
BLOCK_REWARD = 50 * COIN_UNIT    # Madenci ödülü: 5000 birim
INITIAL_DIFFICULTY = 3           # Başlangıçta blok hash'i en az 3 sıfırla ("000...") başlamalı
TARGET_BLOCK_TIME = 10           # Hedef blok üretim süresi: 10 saniye
DIFFICULTY_ADJUST_INTERVAL = 5   # Her 5 blokta bir zorluk yeniden hesaplanır
GENESIS_PREV_HASH = "0" * 64     # İlk bloğun (Genesis) önceki hash alanı
ADDRESS_LENGTH = 40              # Cüzdan adresi uzunluğu (SHA-256 özetinin ilk 40 karakteri)