"""Jeu synthétique de 100 000 lignes × 30 colonnes pour le test de performance."""

from __future__ import annotations

import numpy as np
import pandas as pd


def make_large_frame(n: int = 100_000, seed: int = 0) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    cities = np.array(
        ["Conakry", "Kindia", "Kankan", "Labé", "Boké", "Mamou", "conakry", "Nzérékoré"]
    )
    first = np.array(
        ["Mamadou", "Fatoumata", "Ibrahima", "Mariama", "Alpha", "Kadiatou", "Sékou", "Hawa"]
    )
    last = np.array(["Diallo", "Bah", "Camara", "Barry", "Condé", "Sylla", "Touré", "Keïta"])
    data: dict[str, np.ndarray] = {}
    data["ID"] = np.array([f"ID-{i:07d}" for i in range(n)], dtype=object)
    days = rng.integers(0, 365, n)
    dates = (np.datetime64("2025-01-01") + days.astype("timedelta64[D]")).astype(str)
    data["Date"] = np.array([f"{d[8:10]}/{d[5:7]}/{d[:4]}" for d in dates], dtype=object)
    data["Ville"] = cities[rng.integers(0, len(cities), n)].astype(object)
    data["Client"] = np.char.add(
        np.char.add(first[rng.integers(0, 8, n)], " "), last[rng.integers(0, 8, n)]
    ).astype(object)
    qty = rng.integers(1, 50, n)
    price = rng.integers(1, 100, n) * 1000
    data["Quantité"] = qty.astype(str).astype(object)
    data["Prix unitaire"] = price.astype(str).astype(object)
    data["Montant"] = (qty * price).astype(str).astype(object)
    data["Téléphone"] = np.array(
        [f"+22462{x:07d}" for x in rng.integers(0, 10**7, n)], dtype=object
    )
    data["Email"] = np.array(
        [f"user{x}@exemple.gn" for x in rng.integers(0, 10**6, n)], dtype=object
    )
    data["Âge"] = rng.integers(18, 80, n).astype(str).astype(object)
    data["Sexe"] = np.array(["M", "F"], dtype=object)[rng.integers(0, 2, n)]
    data["Statut"] = np.array(["Actif", "Inactif", "En attente"], dtype=object)[
        rng.integers(0, 3, n)
    ]
    for k in range(18):
        if k % 3 == 0:
            data[f"Mesure {k}"] = np.round(rng.normal(100, 15, n), 2).astype(str).astype(object)
        elif k % 3 == 1:
            data[f"Catégorie {k}"] = np.array([f"Cat {j}" for j in range(12)], dtype=object)[
                rng.integers(0, 12, n)
            ]
        else:
            data[f"Code {k}"] = np.array(
                [f"C{x:05d}" for x in rng.integers(0, 50_000, n)], dtype=object
            )
    df = pd.DataFrame(data, dtype=object)
    # quelques anomalies
    df.loc[rng.integers(0, n, 200), "Montant"] = "NA"
    df.loc[rng.integers(0, n, 100), "Âge"] = "999"
    return df
