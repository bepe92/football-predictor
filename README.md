# FootPredict ⚽

A football match prediction web app powered by the **Poisson distribution model** (Dixon-Coles inspired). Fetches live fixtures from [football-data.org](https://www.football-data.org) and forecasts match outcomes based on each team's attacking and defensive strength relative to the league average.

![Model: Poisson](https://img.shields.io/badge/model-Poisson-4f8ef7) ![Python](https://img.shields.io/badge/python-3.10+-blue) ![Flask](https://img.shields.io/badge/flask-3.x-black)

---

## Features

- **Live data** — fetches matches from the past 3 days and the next 7 days
- **Statistical predictions** — Poisson probability matrix for every match (1 / X / 2 outcomes, predicted scoreline, expected goals)
- **Top European leagues** — Premier League, La Liga, Bundesliga, Serie A, Ligue 1, Champions League, and more
- **Result verification** — finished matches display the actual score next to the prediction so you can see model accuracy
- **Confidence rating** — high / medium / low based on how dominant the top outcome is
- **UI** — dark theme inspired by Flashscore, with date navigation, league filters, team search, and infinite scroll
- **Backend caching** — matches cached for 15 minutes, standings for 1 hour, with API rate-limit throttling

## Prediction model

The app uses a simplified Dixon-Coles model on top of the Poisson distribution:

1. Computes each team's attack and defense strength relative to the league average (goals scored / conceded per game)
2. Calculates Expected Goals (xG) for each side, with a 12% home advantage factor
3. Builds a 7×7 score probability matrix using `P(X=k) = e^-λ · λ^k / k!`
4. Sums probabilities into home-win / draw / away-win and picks the most likely scoreline

See [predictor.py](predictor.py) for the implementation.

## Tech stack

| Layer    | Technology                                          |
| -------- | --------------------------------------------------- |
| Backend  | Python 3.12, Flask                                  |
| Frontend | Vanilla JavaScript, CSS (no frameworks)             |
| Data API | [football-data.org](https://www.football-data.org/) (free tier) |
| Model    | Poisson distribution (Dixon-Coles inspired)         |

## Getting started

### Prerequisites

- Python 3.10+
- A free API key from [football-data.org](https://www.football-data.org/client/register)

### Installation

```bash
# 1. Clone the repo
git clone https://github.com/<your-username>/football-predictor.git
cd football-predictor

# 2. (optional) create a virtual environment
python -m venv .venv
.venv\Scripts\activate          # Windows
# source .venv/bin/activate     # macOS/Linux

# 3. Install dependencies
pip install -r requirements.txt

# 4. Configure your API key
copy .env.example .env          # Windows
# cp .env.example .env          # macOS/Linux
# then open .env and paste your real API key

# 5. Run
python app.py
```

Open <http://localhost:5000> in your browser.

On Windows you can also just double-click `start.bat`.

## Project structure

```
football-predictor/
├── app.py              # Flask backend, API routes, caching
├── predictor.py        # Poisson prediction model
├── requirements.txt    # Python dependencies
├── start.bat           # Windows launcher
├── .env.example        # Template for your env vars
├── templates/
│   └── index.html      # Single-page UI
└── static/
    ├── style.css       # Dark theme styling
    └── script.js       # Frontend logic (fetching, filtering, rendering)
```

## API endpoints

| Endpoint        | Description                                                      |
| --------------- | ---------------------------------------------------------------- |
| `GET /`         | Renders the SPA                                                  |
| `GET /api/matches` | Returns matches enriched with predictions (cached, throttled) |
| `GET /api/status`  | Health check + listing of cached keys                         |

## Notes & limitations

- **Data coverage:** the free football-data.org tier only covers top-tier European leagues and major club/international competitions. Polish Ekstraklasa, lower divisions, etc. are not available.
- **Rate limits:** the free tier is capped at 10 requests/minute, which is why the backend caches aggressively and throttles outgoing requests.
- **For informational use only:** predictions are statistical estimates, not betting advice.

## License

MIT
