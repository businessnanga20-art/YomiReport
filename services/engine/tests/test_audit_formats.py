"""Contrôles FMT (formats invalides)."""

from tests.audit_helpers import frame, run_check


def test_fmt01_phones():
    df = frame({"Téléphone": ["+224622123456", "622 12 34 56", "62212", "+33612345678"]})
    found = run_check("FMT-01", df)
    a = found[0]
    assert set(a.row_indices) == {1, 2}
    assert a.details["invalid_rows"] == [2]
    assert a.suggested_steps[0]["params"] == {"column": "Téléphone", "region": "GN"}
    assert run_check("FMT-01", frame({"Téléphone": ["+224622123456"]})) == []


def test_fmt02_emails():
    found = run_check(
        "FMT-02", frame({"Email": ["a@exemple.gn", "b@@x", "C@Exemple.GN", "pas-un-email"]})
    )
    assert set(found[0].row_indices) == {1, 2, 3}
    assert found[0].details["invalid_count"] == 2
    assert run_check("FMT-02", frame({"Email": ["a@exemple.gn"]})) == []


def test_fmt03_code_pattern():
    codes = [f"EMP-{i:04d}" for i in range(20)] + ["EMP12", "X-0001"]
    found = run_check("FMT-03", frame({"Matricule": codes}))
    assert set(found[0].row_indices) == {20, 21}
    assert run_check("FMT-03", frame({"Matricule": codes[:20]})) == []


def test_fmt04_country_and_postal_codes():
    found = run_check("FMT-04", frame({"Code pays": ["GN", "FR", "SN", "XX", "GN"]}))
    assert found[0].row_indices == [3]
    found = run_check("FMT-04", frame({"Code postal": ["75001", "69002", "13001", "ABC", "33000"]}))
    assert found[0].row_indices == [3]
    assert run_check("FMT-04", frame({"Code pays": ["GN", "FR", "SN"]})) == []


def test_fmt05_gps_swapped_and_out_of_range():
    lat = ["9,51", "10,2", "11,3", "-13,7", "95", "10,8"]
    lon = ["-13,6", "-12,1", "-9,8", "9,6", "-12", "-11,2"]
    found = run_check("FMT-05", frame({"Latitude": lat, "Longitude": lon}))
    assert found[0].details["swapped_rows"] == [3]
    assert found[0].details["out_of_range_rows"] == [4]
    assert run_check("FMT-05", frame({"Latitude": lat[:3], "Longitude": lon[:3]})) == []


def test_fmt05_geopoint_column():
    gps = ["9.51 -13.6 10 5", "10.2 -12.1 0 0", "11.3 -9.8 0 0", "-13.7 9.6 0 0", "10.8 -11.2 0 0"]
    found = run_check("FMT-05", frame({"GPS": gps}))
    assert found[0].details["swapped_rows"] == [3]
