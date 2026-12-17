import hashlib

from ecdsa import BadSignatureError, SECP256k1, SigningKey, VerifyingKey
from ecdsa.errors import MalformedPointError

from backend.core.constants import ADDRESS_LENGTH
from backend.core.hashing import sha256_bytes


def _to_bytes(data: bytes | str) -> bytes:
    """Metin veya bayt girdisini imzalama/doğrulama için ham baytlara çevirir."""
    return data.encode("utf-8") if isinstance(data, str) else data


def generate_keypair() -> tuple[str, str]:
    """secp256k1 eğrisi üzerinde yeni bir (private_key_hex, public_key_hex) çifti üretir."""
    signing_key = SigningKey.generate(curve=SECP256k1)
    verifying_key = signing_key.get_verifying_key()
    return signing_key.to_string().hex(), verifying_key.to_string().hex()


def private_key_to_public_key(private_key_hex: str) -> str:
    """Verilen gizli anahtardan (private key) karşılık gelen açık anahtarı (public key) türetir."""
    signing_key = SigningKey.from_string(
        bytes.fromhex(private_key_hex), curve=SECP256k1
    )
    return signing_key.get_verifying_key().to_string().hex()


def public_key_to_address(public_key_hex: str) -> str:
    """Açık anahtarın ham baytlarının SHA-256 özetinin ilk 40 hex karakterini adres olarak döndürür."""
    pub_bytes = bytes.fromhex(public_key_hex)
    return sha256_bytes(pub_bytes)[:ADDRESS_LENGTH]


def sign_data(private_key_hex: str, data: bytes | str) -> str:
    """Veriyi secp256k1 + SHA-256 ile deterministik ECDSA (RFC 6979) kullanarak imzalar."""
    signing_key = SigningKey.from_string(
        bytes.fromhex(private_key_hex), curve=SECP256k1
    )
    signature = signing_key.sign_deterministic(
        _to_bytes(data), hashfunc=hashlib.sha256
    )
    return signature.hex()


def verify_signature(
    public_key_hex: str, data: bytes | str, signature_hex: str
) -> bool:
    """Verilen ECDSA imzasının açık anahtar ve veri ile eşleşip eşleşmediğini doğrular."""
    try:
        verifying_key = VerifyingKey.from_string(
            bytes.fromhex(public_key_hex), curve=SECP256k1
        )
        return verifying_key.verify(
            bytes.fromhex(signature_hex),
            _to_bytes(data),
            hashfunc=hashlib.sha256,
        )
    except (BadSignatureError, MalformedPointError, ValueError):
        return False
