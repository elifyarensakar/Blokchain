# API Sözleşmesi

Tüm endpoint'ler JSON döner. Çekirdek hataları (`InvalidSignature`, `DoubleSpend`, `UnknownUtxo`, `InvalidBlock`) HTTP `400` kodu ve `{"detail": "<HataTuru>: <mesaj>"}` gövdesiyle iletilir.

| Metod | Endpoint | Açıklama | İstek Gövdesi (Request) | Başarılı Cevap (200 OK) |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/chain` | Zincir özeti ve tüm bloklar | - | `{"height": 1, "difficulty": 3, "blocks": [...]}` |
| `GET` | `/blocks/{height}` | İlgili yükseklikteki blok detayı | - | Blok JSON nesnesi (`data-model.md`) |
| `GET` | `/tx/{txid}` | Onaylanmış veya mempool'daki işlem | - | `{"tx": {...}, "status": "confirmed" \| "pending", "block_height": 1 \| null}` |
| `GET` | `/address/{addr}/utxos` | Adresin harcanmamış çıktıları | - | `{"address": "...", "balance": 5000, "utxos": [{"txid": "...", "vout": 0, "amount": 5000}]}` |
| `GET` | `/mempool` | Blok bekleyen işlemler listesi | - | `{"count": 1, "txs": [...]}` |
| `POST` | `/tx` | Yeni imzalı işlem gönder | İşlem JSON nesnesi (`txid`, `inputs`, `outputs`) | `{"txid": "...", "status": "pending"}` |
| `POST` | `/mine` | Mempool'daki işlemlerle yeni blok kaz | `{"miner_address": "8f9e..."}` | Yeni kazılan Blok JSON nesnesi |
| `GET` | `/proof/{txid}` | İşlem için SPV Merkle kanıtı üret | - | Merkle Kanıtı JSON nesnesi |
| `POST` | `/verify-proof` | Merkle kanıtını doğrula | `{"txid": "...", "merkle_root": "...", "proof": [...]}` | `{"valid": true}` |
| `GET` | `/peers` | Kayıtlı komşu düğümleri listele | - | `{"peers": ["http://localhost:8002"]}` |
| `POST` | `/peers` | Yeni komşu düğüm kaydet | `{"url": "http://localhost:8002"}` | `{"peers": [...]}` |
| `POST` | `/blocks` | Komşu düğümden gelen bloğu kabul et | Blok JSON nesnesi | `{"accepted": true, "height": 2}` |
