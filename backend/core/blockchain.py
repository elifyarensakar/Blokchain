import time
from typing import Any

from backend.core.block import Block
from backend.core.constants import (
    BLOCK_REWARD,
    DIFFICULTY_ADJUST_INTERVAL,
    GENESIS_PREV_HASH,
    INITIAL_DIFFICULTY,
    TARGET_BLOCK_TIME,
)
from backend.core.errors import BlockchainError, InvalidBlock
from backend.core.merkle import (
    build_merkle_proof,
    compute_merkle_root,
    verify_merkle_proof as _verify_merkle_proof,
)
from backend.core.mining import (
    adjust_difficulty,
    is_valid_pow,
    mine_block as mine_pow,
)
from backend.core.transaction import Transaction
from backend.core.utxo import Outpoint, UTXOSet

GENESIS_TIMESTAMP = 1700000000


class Blockchain:
    """Tüm çekirdek blokzincir bileşenlerini (zincir, mempool, UTXO, PoW, Merkle) yöneten ana motor."""

    def __init__(
        self,
        difficulty: int = INITIAL_DIFFICULTY,
        genesis_timestamp: int = GENESIS_TIMESTAMP,
    ) -> None:
        self.chain: list[Block] = []
        self.mempool: list[Transaction] = []
        self.utxos: UTXOSet = UTXOSet()
        self.difficulty: int = difficulty
        self._create_genesis_block(genesis_timestamp)

    def _create_genesis_block(self, timestamp: int) -> None:
        """Tüm düğümlerde aynı hash'i üreten deterministik Genesis (0. blok) bloğunu kurar."""
        genesis = Block(
            height=0,
            prev_hash=GENESIS_PREV_HASH,
            merkle_root=compute_merkle_root([]),
            timestamp=timestamp,
            difficulty=self.difficulty,
            nonce=0,
            txs=[],
        )
        mine_pow(genesis)
        self.chain.append(genesis)

    @property
    def height(self) -> int:
        """Zincirdeki son bloğun yüksekliğini döndürür (sadece Genesis varsa 0)."""
        return len(self.chain) - 1

    @property
    def latest_block(self) -> Block:
        """Zincirdeki en son onaylanmış bloğu döndürür."""
        return self.chain[-1]

    def _pending_spent_outpoints(self) -> set[Outpoint]:
        """Mempool'da bekleyen işlemlerin harcamak üzere ayırdığı tüm UTXO'ları toplar."""
        spent: set[Outpoint] = set()
        for tx in self.mempool:
            for inp in tx.inputs:
                spent.add((inp.txid, inp.vout))
        return spent

    def _expected_difficulty_for_height(self, next_height: int) -> int:
        """Verilen blok yüksekliği için beklenen zorluk seviyesini hesaplar."""
        last_height = next_height - 1
        if last_height >= DIFFICULTY_ADJUST_INTERVAL and last_height % DIFFICULTY_ADJUST_INTERVAL == 0:
            # İlk 5 blokta Genesis'in sabit tarihinden etkilenmemek için 1. bloktan ölçeriz
            if last_height == DIFFICULTY_ADJUST_INTERVAL:
                start_height = 1
            else:
                start_height = last_height - DIFFICULTY_ADJUST_INTERVAL

            actual_interval = last_height - start_height
            elapsed = max(
                0,
                self.chain[last_height].timestamp - self.chain[start_height].timestamp,
            )
            return adjust_difficulty(
                current_difficulty=self.difficulty,
                elapsed_seconds=elapsed,
                interval=actual_interval,
                target_block_time=TARGET_BLOCK_TIME,
            )
        return self.difficulty

    def add_transaction(self, tx: Transaction | dict[str, Any]) -> None:
        """Yeni imzalı işlemi doğrular ve mempool'a ekler; geçersizse özel hata fırlatır."""
        tx_obj = Transaction.from_dict(tx) if isinstance(tx, dict) else tx

        if tx_obj.is_coinbase():
            raise BlockchainError("Coinbase işlemi mempool'a doğrudan eklenemez")

        self.utxos.validate_transaction(
            tx_obj, pending_spent=self._pending_spent_outpoints()
        )
        self.mempool.append(tx_obj)

    def mine_block(
        self, miner_address: str, timestamp: int | None = None
    ) -> Block:
        """Mempool'daki işlemleri coinbase ödülüyle paketler, PoW kazar ve zincire ekler."""
        next_height = len(self.chain)
        next_difficulty = self._expected_difficulty_for_height(next_height)

        staging = self.utxos.clone()
        valid_txs: list[Transaction] = []
        total_fees = 0

        for tx in self.mempool:
            try:
                fee = staging.apply_transaction(tx)
                valid_txs.append(tx)
                total_fees += fee
            except BlockchainError:
                continue

        coinbase = Transaction.create_coinbase(
            miner_address=miner_address,
            block_height=next_height,
            reward=BLOCK_REWARD + total_fees,
        )
        staging.apply_transaction(coinbase)

        block_txs = [coinbase] + valid_txs
        merkle_root = compute_merkle_root([tx.txid for tx in block_txs])

        block = Block(
            height=next_height,
            prev_hash=self.latest_block.hash,
            merkle_root=merkle_root,
            timestamp=int(time.time()) if timestamp is None else timestamp,
            difficulty=next_difficulty,
            nonce=0,
            txs=block_txs,
        )
        mine_pow(block)

        # Kazım başarılı -> yeni UTXO durumunu ve bloğu kalıcı olarak uygula
        self.utxos = staging
        self.chain.append(block)
        self.difficulty = next_difficulty
        self._prune_mempool({tx.txid for tx in valid_txs})
        return block

    def add_block(self, block: Block | dict[str, Any]) -> None:
        """Başka bir P2P düğümden gelen bloğu tüm kurallara göre doğrular ve zincire ekler."""
        block_obj = Block.from_dict(block) if isinstance(block, dict) else block

        if block_obj.height != len(self.chain):
            raise InvalidBlock(
                f"Beklenen blok yüksekliği {len(self.chain)}, gelen {block_obj.height}"
            )

        if block_obj.prev_hash != self.latest_block.hash:
            raise InvalidBlock("prev_hash son bloğun hash'i ile uyuşmuyor")

        expected_difficulty = self._expected_difficulty_for_height(block_obj.height)
        if block_obj.difficulty != expected_difficulty:
            raise InvalidBlock(
                f"Beklenen zorluk {expected_difficulty}, gelen {block_obj.difficulty}"
            )

        recomputed_hash = block_obj.compute_hash()
        if block_obj.hash != recomputed_hash:
            raise InvalidBlock("Blok hash'i başlık alanlarıyla uyuşmuyor")

        if not is_valid_pow(block_obj.hash, block_obj.difficulty):
            raise InvalidBlock("Blok hash'i Proof-of-Work zorluk hedefini sağlamıyor")

        txs: list[Transaction] = [
            Transaction.from_dict(tx) if isinstance(tx, dict) else tx
            for tx in block_obj.txs
        ]
        if not txs or not txs[0].is_coinbase():
            raise InvalidBlock("Bloktaki ilk işlem (indeks 0) coinbase olmalıdır")

        if any(tx.is_coinbase() for tx in txs[1:]):
            raise InvalidBlock("Bir blokta birden fazla coinbase işlemi olamaz")

        coinbase = txs[0]
        if coinbase.txid != coinbase.compute_txid(block_height=block_obj.height):
            raise InvalidBlock("Coinbase txid değeri blok yüksekliğiyle uyuşmuyor")

        expected_merkle_root = compute_merkle_root([tx.txid for tx in txs])
        if block_obj.merkle_root != expected_merkle_root:
            raise InvalidBlock("Blok Merkle kökü işlemlerle uyuşmuyor")

        # Tüm işlemleri kopya UTXO havuzunda atomik olarak dene
        staging = self.utxos.clone()
        total_fees = 0
        try:
            for tx in txs[1:]:
                total_fees += staging.apply_transaction(tx)
        except BlockchainError as exc:
            raise InvalidBlock(f"Blok geçersiz işlem içeriyor: {exc}") from exc

        coinbase_total = sum(out.amount for out in coinbase.outputs)
        if coinbase_total > BLOCK_REWARD + total_fees:
            raise InvalidBlock(
                f"Coinbase ödülü ({coinbase_total}) izin verilen üst sınırı ({BLOCK_REWARD + total_fees}) aşıyor"
            )

        staging.apply_transaction(coinbase)

        # Tüm 7 doğrulama geçti -> bloğu kalıcı olarak kabul et
        block_obj.txs = txs
        self.utxos = staging
        self.chain.append(block_obj)
        self.difficulty = block_obj.difficulty
        self._prune_mempool({tx.txid for tx in txs})

    def _prune_mempool(self, confirmed_txids: set[str]) -> None:
        """Blokta onaylanan veya girdisi artık harcanmış olan işlemleri mempool'dan temizler."""
        remaining: list[Transaction] = []
        pending_spent: set[Outpoint] = set()
        for tx in self.mempool:
            if tx.txid in confirmed_txids:
                continue
            try:
                self.utxos.validate_transaction(tx, pending_spent=pending_spent)
                remaining.append(tx)
                for inp in tx.inputs:
                    pending_spent.add((inp.txid, inp.vout))
            except BlockchainError:
                continue
        self.mempool = remaining

    def get_block(self, height: int) -> Block:
        """Belirtilen yükseklikteki bloğu döndürür."""
        if height < 0 or height >= len(self.chain):
            raise IndexError(f"Block height {height} not found")
        return self.chain[height]

    def get_tx(self, txid: str) -> Transaction:
        """Onaylanmış bloklarda veya mempool'da txid ile işlemi bulup döndürür."""
        for block in self.chain:
            for tx in block.txs:
                if tx.txid == txid:
                    return tx
        for tx in self.mempool:
            if tx.txid == txid:
                return tx
        raise KeyError(f"Transaction {txid} not found")

    def get_tx_status(self, txid: str) -> dict[str, Any]:
        """İşlemin verisini, durumunu ('confirmed'/'pending') ve blok yüksekliğini döndürür."""
        for block in self.chain:
            for tx in block.txs:
                if tx.txid == txid:
                    return {
                        "tx": tx.to_dict(),
                        "status": "confirmed",
                        "block_height": block.height,
                    }
        for tx in self.mempool:
            if tx.txid == txid:
                return {
                    "tx": tx.to_dict(),
                    "status": "pending",
                    "block_height": None,
                }
        raise KeyError(f"Transaction {txid} not found")

    def get_utxos(self, address: str) -> list[dict[str, Any]]:
        """Verilen adresin harcanmamış tüm banknotlarını (UTXO) döndürür."""
        return self.utxos.get_utxos_by_address(address)

    def get_balance(self, address: str) -> int:
        """Verilen adresin toplam harcanmamış bakiyesini döndürür."""
        return self.utxos.get_balance(address)

    def get_merkle_proof(self, txid: str) -> dict[str, Any]:
        """Onaylanmış bir işlem için SPV Merkle kanıtı ve kök hash'ini üretir."""
        for block in self.chain:
            txids = [tx.txid for tx in block.txs]
            if txid in txids:
                return build_merkle_proof(txids, txid)
        raise KeyError(f"Confirmed transaction {txid} not found")

    def verify_merkle_proof(
        self, txid: str, proof: list[dict[str, str]], root: str
    ) -> bool:
        """Verilen Merkle kanıtının kök hash ile eşleşip eşleşmediğini doğrular."""
        return _verify_merkle_proof(txid, proof, root)
