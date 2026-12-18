from typing import Any

from backend.core.crypto import public_key_to_address
from backend.core.errors import (
    BlockchainError,
    DoubleSpend,
    InvalidSignature,
    UnknownUtxo,
)
from backend.core.transaction import Transaction, TxOutput

Outpoint = tuple[str, int]


class UTXOSet:
    """Ağdaki harcanmamış işlem çıktılarını (UTXO havuzunu) yönetir."""

    def __init__(self) -> None:
        self._utxos: dict[Outpoint, TxOutput] = {}
        self._spent: set[Outpoint] = set()

    def clone(self) -> "UTXOSet":
        """UTXO havuzunun bağımsız bir kopyasını (snapshot) döndürür."""
        copy = UTXOSet()
        copy._utxos = dict(self._utxos)
        copy._spent = set(self._spent)
        return copy

    def add_utxo(self, txid: str, vout: int, output: TxOutput) -> None:
        """Havuza yeni bir harcanmamış çıktı (banknot) ekler."""
        self._utxos[(txid, vout)] = output

    def get_utxo(self, txid: str, vout: int) -> TxOutput | None:
        """Belirtilen (txid, vout) havuzda harcanmamışsa döndürür, yoksa None verir."""
        return self._utxos.get((txid, vout))

    def is_spent(self, txid: str, vout: int) -> bool:
        """Belirtilen banknotun daha önce harcanıp harcanmadığını döndürür."""
        return (txid, vout) in self._spent

    def get_utxos_by_address(self, address: str) -> list[dict[str, Any]]:
        """Belirli bir adresin harcanmamış tüm banknotlarını sözlük listesi olarak döndürür."""
        result: list[dict[str, Any]] = []
        for (txid, vout), output in sorted(self._utxos.items()):
            if output.address == address:
                result.append(
                    {
                        "txid": txid,
                        "vout": vout,
                        "amount": output.amount,
                        "address": output.address,
                    }
                )
        return result

    def get_balance(self, address: str) -> int:
        """Bir adresin harcanmamış tüm banknotlarının toplam değerini hesaplar."""
        return sum(
            output.amount
            for output in self._utxos.values()
            if output.address == address
        )

    def validate_transaction(
        self,
        tx: Transaction,
        pending_spent: set[Outpoint] | None = None,
    ) -> int:
        """İşlemi UTXO kurallarına göre doğrular ve işlem ücretini (girdi - çıktı) döndürür."""
        if not tx.outputs:
            raise BlockchainError("İşlem en az bir çıktı içermelidir")

        if tx.is_coinbase():
            return 0

        if not tx.verify_signatures():
            raise InvalidSignature("İşlem imzası veya txid doğrulaması başarısız")

        seen_in_tx: set[Outpoint] = set()
        total_in = 0

        for inp in tx.inputs:
            outpoint: Outpoint = (inp.txid, inp.vout)

            if outpoint in seen_in_tx:
                raise DoubleSpend(
                    f"Aynı UTXO tek işlemde birden fazla kez kullanıldı: {inp.txid}:{inp.vout}"
                )
            if pending_spent is not None and outpoint in pending_spent:
                raise DoubleSpend(
                    f"UTXO zaten mempool'da harcanmayı bekliyor: {inp.txid}:{inp.vout}"
                )
            if outpoint in self._spent:
                raise DoubleSpend(
                    f"UTXO daha önce harcanmış (çifte harcama): {inp.txid}:{inp.vout}"
                )

            utxo = self._utxos.get(outpoint)
            if utxo is None:
                raise UnknownUtxo(
                    f"UTXO havuzda bulunamadı: {inp.txid}:{inp.vout}"
                )

            # Açık anahtardan türetilen adres, banknotun kilitli olduğu adresle eşleşmeli
            signer_address = public_key_to_address(inp.public_key)
            if signer_address != utxo.address:
                raise InvalidSignature(
                    f"Gönderici bu UTXO'nun sahibi değil: {inp.txid}:{inp.vout}"
                )

            seen_in_tx.add(outpoint)
            total_in += utxo.amount

        total_out = sum(out.amount for out in tx.outputs)
        if total_in < total_out:
            raise BlockchainError(
                f"Yetersiz bakiye: girdi toplamı ({total_in}) çıktı toplamından ({total_out}) küçük"
            )

        return total_in - total_out

    def apply_transaction(self, tx: Transaction) -> int:
        """İşlemi doğrular, harcanan UTXO'ları düşer ve yeni çıktıları havuza ekler."""
        fee = self.validate_transaction(tx)

        for inp in tx.inputs:
            outpoint: Outpoint = (inp.txid, inp.vout)
            del self._utxos[outpoint]
            self._spent.add(outpoint)

        for vout, output in enumerate(tx.outputs):
            self._utxos[(tx.txid, vout)] = output

        return fee

    def apply_block_transactions(self, txs: list[Transaction]) -> None:
        """Bir bloktaki tüm işlemleri atomik olarak uygular (biri bozuksa hiçbiri uygulanmaz)."""
        staging = self.clone()
        for tx in txs:
            staging.apply_transaction(tx)
        self._utxos = staging._utxos
        self._spent = staging._spent
