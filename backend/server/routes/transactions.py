from backend.server.p2p import broadcast_tx
from fastapi import APIRouter, HTTPException, Request

from backend.server.schemas import TransactionSchema

router = APIRouter(tags=["Transactions"])


@router.get("/tx/{txid}")
def get_tx(txid: str, request: Request):
    chain = request.app.state.blockchain
    try:
        return chain.get_tx_status(txid)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/tx")
def submit_tx(tx: TransactionSchema, request: Request):
    chain = request.app.state.blockchain
    tx_dict = tx.model_dump()
    chain.add_transaction(tx_dict)
    broadcast_tx(request.app.state.peers, tx_dict)
    return {"txid": tx.txid, "status": "pending"}


@router.get("/mempool")
def get_mempool(request: Request):
    chain = request.app.state.blockchain
    return {
        "count": len(chain.mempool),
        "txs": [tx.to_dict() for tx in chain.mempool],
    }


@router.get("/address/{addr}/utxos")
def get_address_utxos(addr: str, request: Request):
    chain = request.app.state.blockchain
    return {
        "address": addr,
        "balance": chain.get_balance(addr),
        "utxos": chain.get_utxos(addr),
    }