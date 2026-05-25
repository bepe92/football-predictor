"""
Modul predykcji wynikow pilkarskich oparty na rozkladzie Poissona.

Model Dixona-Colesa (uproszczony):
- Oblicza sile ataku i obrony kazdego zespolu na podstawie statystyk ligowych
- Uzywa rozkladu Poissona do wyliczenia prawdopodobienstw konkretnych wynikow
- Uwzglednia przewage gospodarzy (home advantage factor)

Rozklad Poissona: P(X=k) = (e^-lambda * lambda^k) / k!
"""

import math


def poisson_pmf(lam: float, k: int) -> float:
    """
    Oblicza prawdopodobienstwo Poissona P(X = k) dla danego lambda.
    
    Args:
        lam: Oczekiwana liczba golow (expected goals)
        k: Konkretna liczba golow
    
    Returns:
        Prawdopodobienstwo (0.0 - 1.0)
    """
    if lam <= 0:
        return 1.0 if k == 0 else 0.0
    try:
        return math.exp(-lam) * (lam ** k) / math.factorial(k)
    except (OverflowError, ValueError):
        return 0.0


def get_team_stats_from_standings(team_id: int, standings_data: dict) -> dict | None:
    """
    Wyciaga statystyki druzyny ze standings API.
    
    Szuka najpierw w TOTAL, pozniej w HOME, potem w pierwszej dostepnej grupie.
    """
    if not standings_data:
        return None

    preferred_order = ["TOTAL", "HOME", "AWAY"]
    all_groups = standings_data.get("standings", [])

    # Proba w preferowanej kolejnosci
    for pref in preferred_order:
        for group in all_groups:
            if group.get("type") == pref:
                for entry in group.get("table", []):
                    if entry.get("team", {}).get("id") == team_id:
                        return entry

    # Fallback: pierwsza dostepna grupa
    for group in all_groups:
        for entry in group.get("table", []):
            if entry.get("team", {}).get("id") == team_id:
                return entry

    return None


def calculate_league_average(standings_data: dict) -> float:
    """
    Oblicza srednia liczbe golow na mecz w lidze.
    Bierze dane z grupy TOTAL.
    """
    for group in standings_data.get("standings", []):
        if group.get("type") == "TOTAL":
            table = group.get("table", [])
            if not table:
                continue
            total_goals = sum(t.get("goalsFor", 0) for t in table)
            total_games = sum(t.get("playedGames", 0) for t in table)
            if total_games > 0:
                # Dzielimy przez 2, bo kazdy mecz jest liczony dla obu druzyn
                return total_goals / total_games / 2
    return 1.3  # Liga average fallback


def predict_match(home_team_id: int, away_team_id: int, standings_data: dict) -> dict:
    """
    Glowna funkcja predykcji - przewiduje wynik meczu.
    
    Algorytm:
    1. Pobiera statystyki druzyn ze standings
    2. Oblicza sile ataku i obrony wzgledem sredniej ligowej
    3. Wylicza expected goals (xG) dla obu druzyn
    4. Uzywa macierzy Poissona do obliczenia prawdopodobienstw wynikow
    5. Sumuje prawdopodobienstwa: wygrana/remis/porazka
    
    Returns:
        Slownik z predykcja: predicted_score, home_win%, draw%, away_win%, xG
    """

    DEFAULT = {
        "home_win": 45,
        "draw": 25,
        "away_win": 30,
        "predicted_score": "1-1",
        "expected_home": 1.3,
        "expected_away": 1.1,
        "confidence": "low",
        "model": "default"
    }

    if not standings_data:
        return DEFAULT

    try:
        league_avg = calculate_league_average(standings_data)
        if league_avg < 0.3:
            league_avg = 1.3

        home_stats = get_team_stats_from_standings(home_team_id, standings_data)
        away_stats = get_team_stats_from_standings(away_team_id, standings_data)

        if not home_stats or not away_stats:
            return DEFAULT

        home_played = home_stats.get("playedGames", 0)
        away_played = away_stats.get("playedGames", 0)

        if home_played < 2 or away_played < 2:
            return DEFAULT

        # Srednie gole strzelone i stracone na mecz
        home_scored_avg = home_stats.get("goalsFor", 0) / home_played
        home_conceded_avg = home_stats.get("goalsAgainst", 0) / home_played
        away_scored_avg = away_stats.get("goalsFor", 0) / away_played
        away_conceded_avg = away_stats.get("goalsAgainst", 0) / away_played

        # Sila ataku i obrony wzgledem sredniej ligowej
        home_attack_str = home_scored_avg / league_avg if league_avg > 0 else 1.0
        home_defense_str = home_conceded_avg / league_avg if league_avg > 0 else 1.0
        away_attack_str = away_scored_avg / league_avg if league_avg > 0 else 1.0
        away_defense_str = away_conceded_avg / league_avg if league_avg > 0 else 1.0

        # Przewaga gospodarzy (~10-15% wiecej goli dla domu)
        HOME_ADVANTAGE = 1.12

        # Expected Goals (xG)
        xg_home = home_attack_str * away_defense_str * league_avg * HOME_ADVANTAGE
        xg_away = away_attack_str * home_defense_str * league_avg

        # Clamp do rozsadnych wartosci
        xg_home = max(0.3, min(xg_home, 6.0))
        xg_away = max(0.3, min(xg_away, 6.0))

        # Macierz prawdopodobienstw wynikow (0-0 do 6-6)
        MAX_GOALS = 7
        home_win_prob = 0.0
        draw_prob = 0.0
        away_win_prob = 0.0

        best_score = (1, 1)
        best_score_prob = 0.0

        for h in range(MAX_GOALS):
            for a in range(MAX_GOALS):
                prob = poisson_pmf(xg_home, h) * poisson_pmf(xg_away, a)

                if h > a:
                    home_win_prob += prob
                elif h == a:
                    draw_prob += prob
                else:
                    away_win_prob += prob

                if prob > best_score_prob:
                    best_score_prob = prob
                    best_score = (h, a)

        # Normalizacja (suma moze byc < 1 bo obcinamy przy 6 golach)
        total = home_win_prob + draw_prob + away_win_prob
        if total > 0:
            home_win_prob /= total
            draw_prob /= total
            away_win_prob /= total

        # Pewnosc predykcji na podstawie dominacji jednego wyniku
        max_prob = max(home_win_prob, draw_prob, away_win_prob)
        if max_prob > 0.55:
            confidence = "high"
        elif max_prob > 0.40:
            confidence = "medium"
        else:
            confidence = "low"

        return {
            "home_win": round(home_win_prob * 100),
            "draw": round(draw_prob * 100),
            "away_win": round(away_win_prob * 100),
            "predicted_score": f"{best_score[0]}-{best_score[1]}",
            "expected_home": round(xg_home, 2),
            "expected_away": round(xg_away, 2),
            "confidence": confidence,
            "model": "poisson"
        }

    except Exception as e:
        print(f"[Predictor] Blad predykcji dla {home_team_id} vs {away_team_id}: {e}")
        return DEFAULT
