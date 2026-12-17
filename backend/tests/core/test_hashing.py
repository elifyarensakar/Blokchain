from backend.core.hashing import canonical_json, hash_object, sha256_text


def test_sha256_length_and_lowercase():
    digest = sha256_text("merhaba blokzincir")
    assert len(digest) == 64
    assert digest == digest.lower()


def test_canonical_json_key_order_independence():
    obj1 = {"amount": 500, "to": "alice", "from": "bob"}
    obj2 = {"from": "bob", "to": "alice", "amount": 500}

    assert canonical_json(obj1) == '{"amount":500,"from":"bob","to":"alice"}'
    assert hash_object(obj1) == hash_object(obj2)


def test_avalanche_effect():
    h1 = hash_object({"amount": 500})
    h2 = hash_object({"amount": 501})
    assert h1 != h2