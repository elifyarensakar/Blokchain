from fastapi import APIRouter, Request

from backend.server.p2p import sync_with_peer
from backend.server.schemas import AddPeerRequest, BlockSchema

router = APIRouter(tags=["Peers"])


@router.get("/peers")
def get_peers(request: Request):
    return {"peers": sorted(request.app.state.peers)}


@router.post("/peers")
def add_peer(payload: AddPeerRequest, request: Request):
    normalized_url = payload.url.rstrip("/")
    request.app.state.peers.add(normalized_url)

    synced = sync_with_peer(request.app.state.blockchain, normalized_url)
    if synced is not None:
        request.app.state.blockchain = synced

    return {"peers": sorted(request.app.state.peers)}


@router.post("/blocks")
def accept_block(block: BlockSchema, request: Request):
    chain = request.app.state.blockchain
    chain.add_block(block.model_dump())
    return {"accepted": True, "height": chain.height}