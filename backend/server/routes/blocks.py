from fastapi import APIRouter, HTTPException, Request

router = APIRouter(tags=["Blocks"])


@router.get("/chain")
def get_chain(request: Request):
    chain = request.app.state.blockchain
    return {
        "height": chain.height,
        "difficulty": chain.difficulty,
        "blocks": [block.to_dict() for block in chain.chain],
    }


@router.get("/blocks/{height}")
def get_block(height: int, request: Request):
    chain = request.app.state.blockchain
    try:
        block = chain.get_block(height)
        return block.to_dict()
    except IndexError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc