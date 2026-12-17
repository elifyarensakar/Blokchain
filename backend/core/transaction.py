from dataclasses import dataclass, field
from typing import Any

from backend.core.constants import BLOCK_REWARD
from backend.core.crypto import (
    private_key_to_public_key,
    sign_data,
    verify_signature,
)
from backend.core.hashing import hash_object


@dataclass
class TxInput:
    """Harcanacak bir önceki UTXO'yu (banknotu) ve sahibinin imzasını temsil eder."""

    txid: str
    vout: int
    signature: str = ""
    public_key: str = ""

    def __post_init__(self) -> None:
        if isinstance(self.vout, bool) or not isinstance(self.vout, int) or self.vout < 0:
            raise ValueError("vout negatif olmayan bir tam sayı (int) olmalıdır")

    def to_unsigned_dict(self) -> dict[str, Any]:
        """txid hesabına giren imzasız girdi verisini döndürür."""
        return {
            "txid": self.txid,
            "vout": self.vout,
        }

    def to_dict(self) -> dict[str, Any]:
        """Girdiyi API sözleşmesine uygun sözlüğe çevirir."""
        return {
            "txid": self.txid,
            "vout": self.vout,
            "signature": self.signature,
            "public_key": self.public_key,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "TxInput":
        """Sözlükten (JSON) TxInput nesnesi oluşturur."""
        return cls(
            txid=data["txid"],
            vout=data["vout"],
            signature=data.get("signature", ""),
            public_key=data.get("public_key", ""),
        )


@dataclass
class TxOutput:
    """Belirli bir adrese kilitlenen yeni banknotu (çıktıyı) temsil eder."""

    amount: int
    address: str

    def __post_init__(self) -> None:
        if (
            isinstance(self.amount, bool)
            or not isinstance(self.amount, int)
            or self.amount <= 0
        ):
            raise ValueError("amount pozitif bir tam sayı (int) olmalıdır")

    def to_dict(self) -> dict[str, Any]:
        """Çıktıyı API sözleşmesine uygun sözlüğe çevirir."""
        return {
            "amount": self.amount,
            "address": self.address,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "TxOutput":
        """Sözlükten (JSON) TxOutput nesnesi oluşturur."""
        return cls(
            amount=data["amount"],
            address=data["address"],
        )


@dataclass
class Transaction:
    """UTXO tabanlı bir blokzincir işlemini (girdiler -> çıktılar) temsil eder."""

    inputs: list[TxInput] = field(default_factory=list)
    outputs: list[TxOutput] = field(default_factory=list)
    txid: str = ""

    def __post_init__(self) -> None:
        if not self.txid:
            self.txid = self.compute_txid()

    def is_coinbase(self) -> bool:
        """Girdisi boş olan işlemler madenci ödülü (coinbase) işlemidir."""
        return len(self.inputs) == 0

    def unsigned_payload(self, block_height: int | None = None) -> dict[str, Any]:
        """İmzalar hariç, txid hesabına giren kanonik veri yapısını döndürür."""
        payload: dict[str, Any] = {
            "inputs": [inp.to_unsigned_dict() for inp in self.inputs],
            "outputs": [out.to_dict() for out in self.outputs],
        }
        if self.is_coinbase() and block_height is not None:
            # Aynı madenci arka arkaya iki blok kazsa bile coinbase txid benzersiz kalır
            payload["coinbase_height"] = block_height
        return payload

    def compute_txid(self, block_height: int | None = None) -> str:
        """İmzasız işlem verisinin kanonik JSON SHA-256 özetini hesaplar."""
        return hash_object(self.unsigned_payload(block_height=block_height))

    def signing_bytes(self) -> bytes:
        """ECDSA ile imzalanacak txid ham baytlarını döndürür."""
        return bytes.fromhex(self.txid)

    def sign_input(self, index: int, private_key_hex: str) -> None:
        """Belirtilen sıradaki girdiyi göndericinin gizli anahtarıyla imzalar."""
        if self.is_coinbase():
            raise ValueError("Coinbase işlemi imzalanmaz")
        self.txid = self.compute_txid()
        target_input = self.inputs[index]
        target_input.public_key = private_key_to_public_key(private_key_hex)
        target_input.signature = sign_data(private_key_hex, self.signing_bytes())

    def sign_all_inputs(self, private_key_hex: str) -> None:
        """Tüm girdiler aynı cüzdana aitse tek seferde hepsini imzalar."""
        for index in range(len(self.inputs)):
            self.sign_input(index, private_key_hex)

    def verify_signatures(self) -> bool:
        """İşlemin txid bütünlüğünü ve tüm girdilerin ECDSA imzalarını doğrular."""
        if not self.outputs:
            return False
        if self.is_coinbase():
            return bool(self.txid)

        # İmzasız veriden yeniden hesaplanan txid, kayıtlı txid ile birebir aynı olmalı
        if self.txid != self.compute_txid():
            return False

        try:
            message = self.signing_bytes()
        except ValueError:
            return False

        for inp in self.inputs:
            if not inp.signature or not inp.public_key:
                return False
            if not verify_signature(inp.public_key, message, inp.signature):
                return False
        return True

    def to_dict(self) -> dict[str, Any]:
        """İşlemi API sözleşmesine (docs/data-model.md) uygun sözlüğe çevirir."""
        return {
            "txid": self.txid,
            "inputs": [inp.to_dict() for inp in self.inputs],
            "outputs": [out.to_dict() for out in self.outputs],
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "Transaction":
        """Sözlükten (JSON) Transaction nesnesi oluşturur."""
        inputs = [TxInput.from_dict(item) for item in data["inputs"]]
        outputs = [TxOutput.from_dict(item) for item in data["outputs"]]
        return cls(inputs=inputs, outputs=outputs, txid=data.get("txid", ""))

    @classmethod
    def create_coinbase(
        cls,
        miner_address: str,
        block_height: int,
        reward: int = BLOCK_REWARD,
    ) -> "Transaction":
        """Madenciye blok ödülü veren coinbase işlemini oluşturur."""
        tx = cls(
            inputs=[],
            outputs=[TxOutput(amount=reward, address=miner_address)],
            txid="pending",
        )
        tx.txid = tx.compute_txid(block_height=block_height)
        return tx
