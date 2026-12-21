from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from backend.server.routes import blocks, dev, mining, peers, proof, transactions
from backend.core import Blockchain
from backend.core.errors import BlockchainError
from backend.server.routes import blocks

app = FastAPI(title="mini-chain API", version="0.1.0")

# React arayüzü (localhost:5173) backend'e istek atabilsin diye CORS izni
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Çekirdek motoru ve komşu düğüm listesini uygulama durumuna (state) koyuyoruz
app.state.blockchain = Blockchain()
app.state.peers: set[str] = set()


# Merkezi hata yakalayıcı: Tüm çekirdek hatalarını api-contract.md'ye uygun HTTP 400'e çevirir
@app.exception_handler(BlockchainError)
async def blockchain_error_handler(request: Request, exc: BlockchainError):
    return JSONResponse(
        status_code=400,
        content={"detail": f"{type(exc).__name__}: {exc}"},
    )


# Route'ları bağla
app.include_router(blocks.router)
app.include_router(transactions.router)
app.include_router(mining.router)
app.include_router(proof.router)
app.include_router(peers.router)
app.include_router(dev.router)