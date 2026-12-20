from typing import Literal, Optional
from pydantic import BaseModel, Field


class TxInputSchema(BaseModel):
    txid: str
    vout: int
    signature: str
    public_key: str


class TxOutputSchema(BaseModel):
    amount: int
    address: str


class TransactionSchema(BaseModel):
    txid: str
    inputs: list[TxInputSchema] = Field(default_factory=list)
    outputs: list[TxOutputSchema]


class BlockSchema(BaseModel):
    height: int
    hash: str
    prev_hash: str
    merkle_root: str
    timestamp: int
    difficulty: int
    nonce: int
    txs: list[TransactionSchema]


class MerkleProofStepSchema(BaseModel):
    hash: str
    position: Literal["left", "right"]


class MerkleProofSchema(BaseModel):
    txid: str
    merkle_root: str
    proof: list[MerkleProofStepSchema]


class ChainResponse(BaseModel):
    height: int
    difficulty: int
    blocks: list[BlockSchema]


class TxStatusResponse(BaseModel):
    tx: TransactionSchema
    status: Literal["confirmed", "pending"]
    block_height: Optional[int] = None


class UtxoItemSchema(BaseModel):
    txid: str
    vout: int
    amount: int


class AddressUtxosResponse(BaseModel):
    address: str
    balance: int
    utxos: list[UtxoItemSchema]


class MempoolResponse(BaseModel):
    count: int
    txs: list[TransactionSchema]


class SubmitTxResponse(BaseModel):
    txid: str
    status: Literal["pending"] = "pending"


class MineRequest(BaseModel):
    miner_address: str


class VerifyProofResponse(BaseModel):
    valid: bool


class PeersResponse(BaseModel):
    peers: list[str]


class AddPeerRequest(BaseModel):
    url: str


class AcceptBlockResponse(BaseModel):
    accepted: bool
    height: int