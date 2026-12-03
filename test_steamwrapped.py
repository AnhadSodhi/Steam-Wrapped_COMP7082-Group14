import os

import pytest
import requests

BASE_URL = os.getenv("BASE_URL", "http://127.0.0.1:3000")
STEAM_USERNAME = "facade"
FRIEND_USERNAME = "johndoe"


def get(path, **params):
    return requests.get(BASE_URL + path, params=params, timeout=20)


@pytest.fixture(scope="module")
def player():
    response = get("/api/search", q=STEAM_USERNAME)
    assert response.status_code == 200, response.text
    return response.json()


@pytest.fixture(scope="module")
def friend():
    response = get("/api/search", q=FRIEND_USERNAME)
    assert response.status_code == 200, response.text
    return response.json()


@pytest.fixture(scope="module")
def comparison(player):
    response = get("/api/compare", a=player["steamid"], b=FRIEND_USERNAME)
    assert response.status_code == 200, response.text
    return response.json()


def test_homepage():
    assert get("/").status_code == 200


def test_search_by_username(player):
    assert player["name"]
    assert player["isPublic"] is True


def test_invalid_search_values():
    for query in ("", "   ", "!!!invalid-user!!!"):
        response = get("/api/search", q=query)
        assert response.status_code in (400, 404), response.text
        assert response.json().get("error")


def test_comparison_returns_both_players(comparison, player, friend):
    players = comparison["players"]
    assert len(players) == 2
    assert players[0]["profile"]["steamid"] == player["steamid"]
    assert players[1]["profile"]["steamid"] == friend["steamid"]
    assert players[0]["profile"]["steamid"] != players[1]["profile"]["steamid"]


def test_similarity_scores_are_in_range(comparison):
    assert 0 <= comparison["similarity"]["owned"] <= 1
    assert 0 <= comparison["similarity"]["played"] <= 1


def test_shared_games_are_sorted(comparison):
    games = comparison["shared"]
    playtimes = [game["minutesA"] + game["minutesB"] for game in games]
    assert playtimes == sorted(playtimes, reverse=True)
    assert len(games) <= 50
    assert comparison["sharedCount"] >= len(games)
    assert all(game["minutesA"] >= 0 and game["minutesB"] >= 0 for game in games)


def test_compare_rejects_invalid_friend(player):
    response = get("/api/compare", a=player["steamid"], b="!!!invalid-user!!!")
    assert response.status_code in (400, 404), response.text
    assert response.json().get("error")


def test_quiz_profile_has_required_data(player):
    response = get(f"/api/profile/{player['steamid']}")
    assert response.status_code == 200, response.text
    data = response.json()
    assert isinstance(data["allPlayed"], list)
    assert data["totals"]["neverPlayed"] >= 0
    assert all(game["minutesTotal"] >= 0 for game in data["allPlayed"])
