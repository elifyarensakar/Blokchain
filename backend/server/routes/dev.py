from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from backend.core import Blockchain
from backend.core.crypto import generate_keypair, public_key_to_address
from backend.core.transaction import Transaction, TxInput, TxOutput

router = APIRouter(prefix="/dev", tags=["Dev / Demo Helpers"])


class SignInputItem(BaseModel):
    txid: str
    vout: int = Field(ge=0)


class SignOutputItem(BaseModel):
    amount: int = Field(gt=0)
    address: str


class SignTxRequest(BaseModel):
    inputs: list[SignInputItem] = Field(min_length=1)
    outputs: list[SignOutputItem] = Field(min_length=1)
    private_key: str


@router.post("/wallet")
def create_wallet():
    """Yeni bir ECDSA (secp256k1) cüzdan anahtar çifti ve adresi üretir."""
    private_key, public_key = generate_keypair()
    address = public_key_to_address(public_key)
    return {
        "private_key": private_key,
        "public_key": public_key,
        "address": address,
    }


@router.post("/sign")
def sign_transaction(payload: SignTxRequest):
    """Demo yardımcısı: Verilen girdi ve çıktıları private_key ile imzalayıp hazır tx döner."""
    try:
        tx = Transaction(
            inputs=[TxInput(txid=i.txid, vout=i.vout) for i in payload.inputs],
            outputs=[TxOutput(amount=o.amount, address=o.address) for o in payload.outputs],
        )
        tx.sign_all_inputs(payload.private_key)
        return tx.to_dict()
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/reset")
def reset_chain(request: Request):
    """Zinciri ve mempool'u sıfırlar (sadece Genesis bloğu kalır)."""
    request.app.state.blockchain = Blockchain()
    return {"status": "reset", "height": request.app.state.blockchain.height}