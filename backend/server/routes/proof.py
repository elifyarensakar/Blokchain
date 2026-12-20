from fastapi import APIRouter, HTTPException, Request

from backend.server.schemas import MerkleProofSchema

router = APIRouter(tags=["Merkle Proof"])


@router.get("/proof/{txid}")
def get_proof(txid: str, request: Request):
    chain = request.app.state.blockchain
    try:
        return chain.get_merkle_proof(txid)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/verify-proof")
def verify_proof(payload: MerkleProofSchema, request: Request):
    chain = request.app.state.blockchain
    proof_steps = [step.model_dump() for step in payload.proof]
    valid = chain.verify_merkle_proof(
        payload.txid, proof_steps, payload.merkle_root
    )
    return {"valid": valid}