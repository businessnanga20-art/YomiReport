# ruff: noqa: E501  (gabarits de code R et descriptions en français)
"""Aides à la génération de code R (tidyverse) pour le script exporté."""

from __future__ import annotations

from typing import Any


def r_str(value: str) -> str:
    escaped = (
        str(value)
        .replace("\\", "\\\\")
        .replace('"', '\\"')
        .replace("\n", "\\n")
        .replace("\t", "\\t")
    )
    return f'"{escaped}"'


def r_value(value: Any) -> str:
    """Littéral R équivalent à une valeur JSON."""
    if value is None:
        return "NULL"
    if isinstance(value, bool):
        return "TRUE" if value else "FALSE"
    if isinstance(value, (int, float)):
        return repr(value)
    if isinstance(value, str):
        return r_str(value)
    if isinstance(value, (list, tuple)):
        if all(isinstance(v, str) for v in value):
            return "c(" + ", ".join(r_str(v) for v in value) + ")"
        if all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in value):
            return "c(" + ", ".join(repr(v) for v in value) + ")"
        return "list(" + ", ".join(r_value(v) for v in value) + ")"
    if isinstance(value, dict):
        items = ", ".join(f"{r_str(k)} = {r_value(v)}" for k, v in value.items())
        return f"list({items})"
    return r_str(str(value))


def r_col(name: str) -> str:
    return f"df[[{r_str(name)}]]"


R_PRELUDE = r"""
# ---------------------------------------------------------------------------
# Fonctions utilitaires (équivalents R des opérations YomiReport)
# ---------------------------------------------------------------------------

yr_vide <- function(x) is.na(x) | str_trim(as.character(x)) == ""

yr_texte <- function(x) {
  if (inherits(x, "POSIXct") || inherits(x, "Date")) return(format(x, "%Y-%m-%d"))
  if (is.logical(x)) return(ifelse(is.na(x), NA_character_, ifelse(x, "VRAI", "FAUX")))
  if (is.numeric(x)) return(ifelse(is.na(x), NA_character_, format(x, scientific = FALSE, trim = TRUE, drop0trailing = TRUE)))
  as.character(x)
}

yr_noms_uniques <- function(noms) {
  noms <- str_trim(ifelse(is.na(noms), "", as.character(noms)))
  noms[noms == ""] <- paste("Colonne", which(noms == ""))
  vus <- character(0)
  for (i in seq_along(noms)) {
    base <- noms[i]; candidat <- base; k <- 2
    while (candidat %in% vus) { candidat <- paste0(base, " (", k, ")"); k <- k + 1 }
    noms[i] <- candidat; vus <- c(vus, candidat)
  }
  noms
}

yr_nombre_valeur <- function(v, decimal = ",", milliers = " ", retirer_symboles = TRUE) {
  if (is.na(v)) return(NA_real_)
  t <- str_trim(str_replace_all(as.character(v), "[\u00a0\u202f\u2009\u2007]", " "))
  t <- str_replace_all(t, "\u2212", "-")
  if (t == "") return(NA_real_)
  negatif <- FALSE
  if (str_detect(t, "^\\(.*\\)$")) { negatif <- TRUE; t <- str_trim(str_sub(t, 2, -2)) }
  compact <- str_replace_all(t, " ", "")
  if (str_detect(compact, "^[-+]?\\d+([.,]\\d+)?[eE][-+]?\\d+$")) {
    n <- as.numeric(str_replace(compact, ",", "."))
    return(if (negatif) -n else n)
  }
  if (retirer_symboles) {
    m <- str_extract(t, "[-+]?\\s*\\d[\\d\\s.,']*")
    if (is.na(m)) return(NA_real_)
    reste <- str_replace(t, fixed(m), "")
    if (str_detect(reste, "\\d")) return(NA_real_)
    t <- m
  }
  t <- str_replace_all(t, "[ ']", "")
  t <- str_replace(t, "[.,]$", "")
  if (!str_detect(t, "^[-+]?\\d[\\d.,]*$")) return(NA_real_)
  signe <- if (str_starts(t, "-")) -1 else 1
  corps <- str_replace(t, "^[-+]", "")
  nb_points <- str_count(corps, fixed(".")); nb_virgules <- str_count(corps, fixed(","))
  if (nb_points > 0 && nb_virgules > 0) {
    dernier_point <- max(str_locate_all(corps, fixed("."))[[1]][, 1])
    derniere_virgule <- max(str_locate_all(corps, fixed(","))[[1]][, 1])
    dec <- if (dernier_point > derniere_virgule) "." else ","
    sep <- if (dec == ".") "," else "."
    if (str_count(corps, fixed(dec)) > 1) return(NA_real_)
    corps <- str_replace(str_replace_all(corps, fixed(sep), ""), fixed(dec), ".")
  } else if (nb_points + nb_virgules > 0) {
    ch <- if (nb_points > 0) "." else ","
    groupes <- str_split(corps, fixed(ch))[[1]]
    milliers_ok <- all(nchar(groupes[-1]) == 3) && nchar(groupes[1]) <= 3
    if (nb_points + nb_virgules > 1) {
      if (!milliers_ok) return(NA_real_)
      est_decimal <- FALSE
    } else if (ch == decimal) {
      est_decimal <- TRUE
    } else if (ch == milliers) {
      est_decimal <- !milliers_ok
    } else {
      est_decimal <- nchar(groupes[2]) != 3
    }
    corps <- if (est_decimal) str_replace(corps, fixed(ch), ".") else str_replace_all(corps, fixed(ch), "")
  }
  n <- signe * as.numeric(corps)
  if (negatif) -n else n
}

yr_nombre <- function(x, decimal = ",", milliers = " ", retirer_symboles = TRUE) {
  if (is.numeric(x)) return(as.numeric(x))
  vapply(x, yr_nombre_valeur, numeric(1), decimal = decimal, milliers = milliers,
         retirer_symboles = retirer_symboles, USE.NAMES = FALSE)
}

yr_mois_fr <- function(x) {
  mois <- c("janvier" = "01", "janv" = "01", "février" = "02", "fevrier" = "02", "févr" = "02",
            "mars" = "03", "avril" = "04", "avr" = "04", "mai" = "05", "juin" = "06",
            "juillet" = "07", "juil" = "07", "août" = "08", "aout" = "08", "septembre" = "09",
            "sept" = "09", "octobre" = "10", "oct" = "10", "novembre" = "11", "nov" = "11",
            "décembre" = "12", "decembre" = "12", "déc" = "12")
  x <- str_to_lower(str_trim(x))
  x <- str_replace_all(x, "\\b1er\\b", "1")
  for (nom in names(mois)[order(-nchar(names(mois)))]) {
    x <- str_replace_all(x, paste0("\\b", nom, "\\b\\.?"), paste0(" ", mois[[nom]], " "))
  }
  str_squish(str_replace_all(x, ",", " "))
}

yr_date <- function(x, formats = NULL, jour_en_premier = TRUE) {
  if (inherits(x, "POSIXct") || inherits(x, "Date")) return(as.POSIXct(x, tz = "UTC"))
  if (length(formats) == 0) {
    formats <- c("%Y-%m-%d", "%Y-%m-%d %H:%M:%S", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%d %H:%M", "%Y/%m/%d")
    formats <- c(formats, if (jour_en_premier)
      c("%d/%m/%Y", "%d-%m-%Y", "%d.%m.%Y", "%d/%m/%Y %H:%M", "%d/%m/%Y %H:%M:%S", "%d/%m/%y", "%d-%m-%y", "%d %m %Y", "%d %m %y")
    else
      c("%m/%d/%Y", "%m-%d-%Y", "%m.%d.%Y", "%m/%d/%Y %H:%M", "%m/%d/%Y %H:%M:%S", "%m/%d/%y", "%m-%d-%y", "%m %d %Y", "%m %d %y"))
  }
  formats <- str_replace_all(unlist(formats), "%[bB]", "%m")
  texte <- str_trim(as.character(x))
  candidats <- list(texte, yr_mois_fr(texte))
  res <- as.POSIXct(rep(NA_real_, length(x)), origin = "1970-01-01", tz = "UTC")
  for (f in formats) {
    for (cand in candidats) {
      essai <- as.POSIXct(strptime(cand, f, tz = "UTC"))
      res[is.na(res)] <- essai[is.na(res)]
    }
  }
  res
}

yr_date_excel <- function(x) {
  if (inherits(x, "POSIXct") || inherits(x, "Date")) return(as.POSIXct(x, tz = "UTC"))
  n <- yr_nombre(x, decimal = ".", milliers = "", retirer_symboles = FALSE)
  n[!is.na(n) & (n < 1 | n >= 2958466)] <- NA
  as.POSIXct(round(n * 86400), origin = "1899-12-30", tz = "UTC")
}

yr_cle <- function(x) str_to_lower(str_trim(yr_texte(x)))

yr_condition <- function(df, cond) {
  if (!is.null(cond$all)) return(Reduce(`&`, lapply(cond$all, function(c) yr_condition(df, c))))
  if (!is.null(cond$any)) return(Reduce(`|`, lapply(cond$any, function(c) yr_condition(df, c))))
  if (!is.null(cond[["not"]])) return(!yr_condition(df, cond[["not"]]))
  x <- df[[cond$column]]; op <- cond$op; v <- cond$value
  if (op == "is_null") return(yr_vide(x))
  if (op == "not_null") return(!yr_vide(x))
  if (op == "contains") return(!is.na(x) & str_detect(str_to_lower(yr_texte(x)), fixed(str_to_lower(v))))
  if (op == "starts_with") return(!is.na(x) & str_starts(yr_cle(x), fixed(str_to_lower(str_trim(v)))))
  if (op == "regex") return(!is.na(x) & str_detect(yr_texte(x), v))
  if (op %in% c("in", "not_in")) {
    dedans <- !is.na(x) & yr_cle(x) %in% str_to_lower(str_trim(yr_texte(unlist(v))))
    return(if (op == "in") dedans else !dedans)
  }
  comparer <- function(a, b) switch(op, eq = a == b, ne = a != b, lt = a < b, le = a <= b, gt = a > b, ge = a >= b)
  if (is.numeric(x)) { r <- comparer(x, as.numeric(v)) }
  else if (inherits(x, "POSIXct")) { r <- comparer(x, as.POSIXct(v, tz = "UTC")) }
  else if (op %in% c("eq", "ne")) { r <- comparer(str_trim(x), str_trim(yr_texte(v))); if (op == "ne") r[is.na(x)] <- TRUE }
  else { r <- comparer(yr_nombre(x), yr_nombre(as.character(v))) }
  !is.na(r) & r
}

yr_titre <- function(x) {
  x <- str_to_lower(x)
  str_replace_all(x, "(^|[\\s\\-'\u2019(/])(\\w)", function(m) str_to_upper(m))
}

yr_phrase <- function(x) {
  x <- str_to_lower(x)
  str_replace(x, "[[:alpha:]]", function(m) str_to_upper(m))
}

yr_cle_correspondance <- function(x, ignorer_casse = TRUE) {
  cle <- str_squish(x)
  if (ignorer_casse) str_to_lower(cle) else cle
}

yr_inserer_apres <- function(df, ancre, nom, valeurs) {
  df[[nom]] <- valeurs
  if (ancre %in% names(df) && nom != ancre) df <- relocate(df, all_of(nom), .after = all_of(ancre))
  df
}
"""
