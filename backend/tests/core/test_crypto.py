from backend.core.constants import ADDRESS_LENGTH
from backend.core.crypto import (
    generate_keypair,
    private_key_to_public_key,
    public_key_to_address,
    sign_data,
    verify_signature,
)


def test_keypair_and_address_format():
    priv, pub = generate_keypair()

    # secp256k1: private key = 32 bayt (64 hex), ham public key = 64 bayt (128 hex)
    assert len(priv) == 64
    assert len(pub) == 128
    assert private_key_to_public_key(priv) == pub

    addr = public_key_to_address(pub)
    assert len(addr) == ADDRESS_LENGTH
    assert addr == addr.lower()
    # Aynı public key her zaman aynı adresi üretmeli (deterministik)
    assert public_key_to_address(pub) == addr


def test_sign_and_verify_valid_message():
    priv, pub = generate_keypair()
    txid = "a" * 64

    sig = sign_data(priv, txid)
    assert len(sig) == 128  # r (32 bayt) + s (32 bayt) = 64 bayt = 128 hex
    assert verify_signature(pub, txid, sig) is True
    # Deterministik imza (RFC 6979): aynı veri + aynı anahtar -> aynı imza
    assert sign_data(priv, txid) == sig


def test_verify_fails_on_tampered_message_or_wrong_key():
    priv_alice, pub_alice = generate_keypair()
    _, pub_bob = generate_keypair()

    message = "txid-orijinal"
    sig = sign_data(priv_alice, message)

    # Mesaj değişirse imza geçersiz olmalı
    assert verify_signature(pub_alice, "txid-degistirildi", sig) is False
    # Başkasının açık anahtarıyla doğrulama başarısız olmalı
    assert verify_signature(pub_bob, message, sig) is False


def test_verify_fails_safely_on_malformed_inputs():
    _, pub = generate_keypair()

    assert verify_signature(pub, "mesaj", "not-valid-hex") is False
    assert verify_signature(pub, "mesaj", "00" * 10) is False
    assert verify_signature("invalid-pubkey", "mesaj", "00" * 64) is False
