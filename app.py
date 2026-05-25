"""
FootPredict - Backend Flask
Pobiera nadchodzace mecze pilkarskie z football-data.org
i generuje predykcje wynikow przy uzyciu modelu Poissona.
"""

import os
import sys
import time
from datetime import datetime, timedelta

import requests
from dotenv import load_dotenv
from flask import Flask, jsonify, render_template

from predictor import predict_match

# ─────────────────────────────────────────────
# Konfiguracja
# ─────────────────────────────────────────────
load_dotenv()

API_KEY = os.environ.get("FOOTBALL_DATA_API_KEY")
if not API_KEY:
    print("[Config] BRAK klucza API. Utworz plik .env z linia:")
    print('  FOOTBALL_DATA_API_KEY="twoj_klucz_z_football-data.org"')
    sys.exit(1)

BASE_URL = "https://api.football-data.org/v4"
HEADERS = {"X-Auth-Token": API_KEY}

MATCHES_TTL = 900       # cache meczow: 15 minut
STANDINGS_TTL = 3600    # cache standings: 1 godzina
REQUEST_DELAY = 0.7     # opoznienie miedzy requestami (rate limit: 10/min)
MAX_MATCHES = 60        # maks ilosc meczow do wyswietlenia

app = Flask(__name__)

# Prosty in-memory cache
_cache: dict = {}
_last_api_call: float = 0.0


# ─────────────────────────────────────────────
# Narzedzia pomocnicze
# ─────────────────────────────────────────────

def throttled_get(url: str) -> requests.Response | None:
    """Wykonuje GET z zachowaniem rate limitu API."""
    global _last_api_call
    elapsed = time.time() - _last_api_call
    if elapsed < REQUEST_DELAY:
        time.sleep(REQUEST_DELAY - elapsed)
    _last_api_call = time.time()

    try:
        resp = requests.get(url, headers=HEADERS, timeout=12)
        return resp
    except requests.RequestException as e:
        print(f"[API] Blad polaczenia: {e}")
        return None


def get_cached(key: str, fetcher, ttl: int):
    """Zwraca dane z cache lub wywoluje fetcher i zapisuje wynik."""
    now = time.time()
    entry = _cache.get(key)
    if entry and (now - entry["ts"]) < ttl:
        return entry["data"]
    data = fetcher()
    _cache[key] = {"data": data, "ts": now}
    return data


def utc_to_warsaw(utc_str: str) -> tuple[str, str]:
    """Konwertuje string UTC na date i godzine w strefie Warsaw (UTC+2)."""
    try:
        dt = datetime.strptime(utc_str, "%Y-%m-%dT%H:%M:%SZ")
        dt_warsaw = dt + timedelta(hours=2)
        return dt_warsaw.strftime("%d.%m.%Y"), dt_warsaw.strftime("%H:%M")
    except (ValueError, TypeError):
        return "", ""


# ─────────────────────────────────────────────
# Pobieranie danych z API
# ─────────────────────────────────────────────

def fetch_matches() -> list:
    """Pobiera mecze: 3 dni wstecz (historyczne) + 7 dni naprzod (nadchodzace)."""
    date_from = (datetime.now() - timedelta(days=3)).strftime("%Y-%m-%d")
    date_to = (datetime.now() + timedelta(days=7)).strftime("%Y-%m-%d")
    url = f"{BASE_URL}/matches?dateFrom={date_from}&dateTo={date_to}"

    resp = throttled_get(url)
    if resp and resp.status_code == 200:
        return resp.json().get("matches", [])

    if resp:
        print(f"[API] Blad pobierania meczow: HTTP {resp.status_code}")
    return []


def fetch_standings(competition_id: int) -> dict | None:
    """Pobiera tabele ligowa dla danej ligi."""
    url = f"{BASE_URL}/competitions/{competition_id}/standings"
    resp = throttled_get(url)
    if resp and resp.status_code == 200:
        return resp.json()
    return None


# ─────────────────────────────────────────────
# Trasy Flask
# ─────────────────────────────────────────────

@app.route("/")
def index():
    return render_template("index.html")


@app.route("/api/matches")
def api_matches():
    """
    Glowny endpoint - zwraca liste nadchodzacych meczow z predykcjami.
    
    Response JSON:
    [
      {
        id, competition, competition_code, competition_emblem,
        home_team, away_team, home_crest, away_crest,
        date, time, utc_date,
        prediction: { home_win, draw, away_win, predicted_score, expected_home, expected_away, confidence, model }
      },
      ...
    ]
    """
    matches = get_cached("all_matches", fetch_matches, MATCHES_TTL)

    results = []
    local_standings: dict = {}

    for match in matches[:MAX_MATCHES]:
        competition = match.get("competition", {})
        comp_id = competition.get("id")
        comp_name = competition.get("name", "")
        comp_code = competition.get("code", "")
        comp_emblem = competition.get("emblem", "")

        home = match.get("homeTeam", {})
        away = match.get("awayTeam", {})

        home_id = home.get("id")
        away_id = away.get("id")

        if not home_id or not away_id:
            continue

        home_name = home.get("shortName") or home.get("name", "?")
        away_name = away.get("shortName") or away.get("name", "?")

        status = match.get("status", "SCHEDULED")  # SCHEDULED, TIMED, FINISHED, IN_PLAY, etc.

        # Wynik rzeczywisty dla zakonczonych meczow
        actual_score = None
        if status == "FINISHED":
            score = match.get("score", {})
            ft = score.get("fullTime", {})
            h_goals = ft.get("home")
            a_goals = ft.get("away")
            if h_goals is not None and a_goals is not None:
                actual_score = f"{h_goals}-{a_goals}"

        # Cache standings na poziomie tego requestu
        if comp_id not in local_standings:
            local_standings[comp_id] = get_cached(
                f"standings_{comp_id}",
                lambda cid=comp_id: fetch_standings(cid),
                STANDINGS_TTL
            )

        standings = local_standings.get(comp_id)
        prediction = predict_match(home_id, away_id, standings)

        date_str, time_str = utc_to_warsaw(match.get("utcDate", ""))

        results.append({
            "id": match.get("id"),
            "competition": comp_name,
            "competition_code": comp_code,
            "competition_emblem": comp_emblem,
            "home_team": home_name,
            "away_team": away_name,
            "home_crest": home.get("crest", ""),
            "away_crest": away.get("crest", ""),
            "date": date_str,
            "time": time_str,
            "utc_date": match.get("utcDate", ""),
            "status": status,
            "actual_score": actual_score,
            "prediction": prediction
        })

    # Sortuj: najnowsze historyczne na gorze, potem nadchodzace
    results.sort(key=lambda m: m.get("utc_date", ""))

    return jsonify(results)


@app.route("/api/status")
def api_status():
    """Endpoint healthcheck."""
    return jsonify({
        "status": "ok",
        "timestamp": datetime.now().isoformat(),
        "cached_keys": list(_cache.keys())
    })


# ─────────────────────────────────────────────
# Start
# ─────────────────────────────────────────────

if __name__ == "__main__":
    print("=" * 50)
    print("  FootPredict - uruchamianie serwera...")
    print("  Otworz: http://localhost:5000")
    print("=" * 50)
    app.run(debug=True, port=5000)
