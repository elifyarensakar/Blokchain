from fastapi import APIRouter, Request

from backend.server.schemas import MineRequest

router = APIRouter(tags=["Mining"])


@router.post("/mine")
def mine_block(payload: MineRequest, request: Request):
    chain = request.app.state.blockchain
    block = chain.mine_block(payload.miner_address)
    return block.to_dict()