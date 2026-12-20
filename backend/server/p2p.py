import httpx

from backend.core import Blockchain
from backend.core.errors import BlockchainError


def broadcast_block(peers: set[str], block_dict: dict) -> None:
    """Yeni kazılan bloğu tüm komşu düğümlere HTTP POST ile yayar."""
    with httpx.Client(timeout=3.0) as client:
        for peer in list(peers):
            try:
                client.post(f"{peer}/blocks", json=block_dict)
            except httpx.RequestError:
                # Komşu düğüm o an kapalıysa veya ulaşılamıyorsa bu düğümü çökertme
                continue


def broadcast_tx(peers: set[str], tx_dict: dict) -> None:
    """Yeni işlemi tüm komşu düğümlere HTTP POST ile yayar."""
    with httpx.Client(timeout=3.0) as client:
        for peer in list(peers):
            try:
                client.post(f"{peer}/tx", json=tx_dict)
            except httpx.RequestError:
                continue


def sync_with_peer(current_chain: Blockchain, peer_url: str) -> Blockchain | None:
    """
    Komşunun zincirini çeker. Daha uzunsa ve tüm blokları geçerliyse
    yeni senkronize Blockchain nesnesini döndürür; aksi hâlde None döner.
    """
    try:
        with httpx.Client(timeout=3.0) as client:
            res = client.get(f"{peer_url}/chain")
            res.raise_for_status()
            data = res.json()
    except httpx.RequestError:
        return None

    remote_blocks = data.get("blocks", [])
    if len(remote_blocks) <= len(current_chain.chain):
        return None

    # Sıfırdan temiz bir zincir kurup komşunun bloklarını (Genesis hariç) doğrula
    candidate = Blockchain()
    if remote_blocks[0]["hash"] != candidate.chain[0].hash:
        return None

    try:
        for block_dict in remote_blocks[1:]:
            candidate.add_block(block_dict)
    except BlockchainError:
        return None

    return candidate