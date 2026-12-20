"""Masquage et pseudonymisation."""

from app.privacy import hash_value, is_sensitive_role, mask_value


def test_mask_value():
    assert mask_value("Mamadou Diallo", "nom_personne") == "M***** D*****"
    assert mask_value("mamadou@gmail.com", "email") == "m***@g***.com"
    assert mask_value("+224 622 12 34 56", "telephone") == "+*** *** ** ** 56"
    assert mask_value("12/05/1990", "date_naissance") == "**/**/1990"
    assert mask_value("Positif", "autre") == "*****"
    assert mask_value(None, "email") is None


def test_hash_and_roles():
    h = hash_value("Diallo", "sel-org")
    assert (
        len(h) == 64
        and h == hash_value(" Diallo ", "sel-org")
        and h != hash_value("Diallo", "autre")
    )
    assert is_sensitive_role("telephone") and not is_sensitive_role("ville")
