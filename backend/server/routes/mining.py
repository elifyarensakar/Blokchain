from fastapi import APIRouter, Request

from backend.server.p2p import broadcast_block
from backend.server.schemas import MineRequest

router = APIRouter(tags=["Mining"])


@router.post("/mine")
def mine_block(payload: MineRequest, request: Request):
    chain = request.app.state.blockchain
    block = chain.mine_block(payload.miner_address)
    block_dict = block.to_dict()
    broadcast_block(request.app.state.peers, block_dict)
    return block_dict