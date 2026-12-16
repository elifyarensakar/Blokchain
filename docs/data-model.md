Bu dosya Kişi 1 (Core) ve Kişi 2 (Server/UI) arasındaki ortak veri kurallarını belirler. Değişiklik için iki tarafın onayı gerekir.

## 1. Temel Kurallar
- **Hash Formatı:** Küçük harfli 64 karakterlik hex string (ör. `"9c1e4a..."`).
- **Kanonik JSON:** Hash'lenecek tüm nesneler `json.dumps(obj, sort_keys=True, separators=(",", ":"))` formatıyla serileştirilir.
- **Miktarlar:** Tam sayı (`int`) birim kullanılır. `1 coin = 100 birim`. Ondalık (`float`) kullanılmaz.
- **Adres Formatı:** Sıkıştırılmış veya ham açık anahtarın (public key) SHA-256 hash'inin ilk **40 hex karakteri**.
- **Zaman Damgası:** Unix saniyesi (`int`, ör. `1765900000`).
- **Zorluk (Difficulty):** Blok hash'inin başında bulunması gereken `"0"` karakteri sayısı. Başlangıç değeri: `3`. Hedef blok süresi: `10` saniye (her `5` blokta bir güncellenir).
- **Blok Ödülü:** `5000` birim (`50 coin`).

## 2. Veri Yapıları

### İşlem Girdisi (TxInput)
- `txid`: Harcanacak önceki işlemin kimliği
- `vout`: Önceki işlemin çıktısındaki sıra numarası (indeks)
- `signature`: `txid` baytları üzerine ECDSA (`secp256k1`) ile atılmış imza (hex)
- `public_key`: Göndericinin açık anahtarı (hex)
- *(Coinbase işlemlerinde `inputs` listesi boştur: `[]`.)*

### İşlem Çıktısı (TxOutput)
- `amount`: Tam sayı birim cinsinden miktar (ör. `3000`)
- `address`: Alıcı adresi (40 hex karakter, ör. `"8f9e..."`)

### İşlem (Transaction)
- `txid`: İmzalar hariç işlem verisinin (`inputs` içindeki `txid` ve `vout` + `outputs`) kanonik JSON SHA-256 hash'i.
- `inputs`: `TxInput` listesi
- `outputs`: `TxOutput` listesi

### Blok (Block)
- `height`: Blok yüksekliği (`int`, genesis bloğu `0`)
- `hash`: Blok başlığının SHA-256 hash'i (`difficulty` kadar `"0"` ile başlar)
- `prev_hash`: Önceki bloğun hash'i (genesis için `"0" * 64`)
- `merkle_root`: Bloktaki işlemlerin Merkle ağacı kök hash'i
- `timestamp`: Unix saniyesi (`int`)
- `difficulty`: Bloğun kazıldığı andaki zorluk (`int`)
- `nonce`: Hedef hash'i sağlayan sayaç (`int`)
- `txs`: Blok içindeki `Transaction` nesneleri listesi

### Merkle Kanıtı (Merkle Proof)
- Tek sayıda yaprak varsa son yaprak kendisiyle eşlenir.
- `txid`: Kanıtlanan işlemin kimliği
- `merkle_root`: Bloğun Merkle kök hash'i
- `proof`: Komşu düğümlerin listesi (`[{"hash": "ab12...", "position": "left"}, {"hash": "ef56...", "position": "right"}]`)

## 3. Hata Türleri (`backend/core/errors.py`)
Çekirdek katmanı geçersiz durumlarda şu istisnaları fırlatır; API katmanı bunları HTTP `400 Bad Request` olarak döndürür:
- `InvalidSignature`: İmza doğrulaması başarısız.
- `DoubleSpend`: Harcanmış veya mempool'da bekleyen UTXO tekrar kullanılmaya çalışıldı.
- `UnknownUtxo`: Belirtilen `txid:vout` UTXO havuzunda yok.
- `InvalidBlock`: Blok hash'i zorluğu sağlamıyor, `prev_hash` uyuşmuyor veya `merkle_root` hatalı.
