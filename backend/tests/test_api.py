import io

import pytest
from fastapi.testclient import TestClient


@pytest.fixture(scope="module")
def client(tmp_path_factory):
    import importlib
    import os

    db = tmp_path_factory.mktemp("db") / "api.db"
    os.environ["DATABASE_URL"] = f"sqlite:///{db}"
    import app.config, app.db, app.main  # noqa: E401
    importlib.reload(app.config)
    importlib.reload(app.db)
    import app.models
    importlib.reload(app.models)
    importlib.reload(app.main)
    with TestClient(app.main.app) as c:
        yield c


def test_health_and_catalog(client):
    assert client.get("/api/health").json() == {"status": "ok"}
    assert any(i["name"] == "rsi" for i in client.get("/api/indicators").json())


def test_full_flow(client):
    comp = client.post("/api/compile", json={"text": "Buy when the 10 EMA crosses above the 30 EMA. Exit when RSI > 70."}).json()
    assert comp["ok"]
    s = client.post("/api/strategies", json={"name": "EMA test", "description": comp["source_text"], "compiled": comp}).json()
    ev = client.post("/api/evaluate", json={"strategy": comp["strategy"], "data": {"source": "synthetic", "scenario": "volatile", "bars": 250}, "strategy_id": s["id"], "strategy_name": "EMA test"})
    assert ev.status_code == 200, ev.text
    body = ev.json()
    assert body["experiment_id"]
    ex = client.post("/api/explain", json={"strategy": comp["strategy"], "data": {"source": "synthetic", "scenario": "volatile", "bars": 250}, "index": 100})
    assert ex.status_code == 200 and ex.json()["entry"]["label"]
    dup = client.post(f"/api/strategies/{s['id']}/duplicate").json()
    assert dup["name"].endswith("(copy)")
    upd = client.patch(f"/api/strategies/{dup['id']}", json={"description": "Buy when RSI < 25"}).json()
    assert "RSI(14)" in upd["compiled"]["summary"]["entry"]
    assert client.delete(f"/api/strategies/{dup['id']}").status_code == 204
    dash = client.get("/api/dashboard").json()
    assert dash["counts"]["strategies"] >= 5 and dash["recent_experiments"]


def test_invalid_strategy_rejected(client):
    r = client.post("/api/evaluate", json={"strategy": {"entry": {"type": "bogus"}}})
    assert r.status_code == 422


def test_csv_upload(client):
    csv = client.get("/api/data/sample.csv").text
    r = client.post("/api/datasets", files={"file": ("demo.csv", io.BytesIO(csv.encode()), "text/csv")}, data={"name": "Demo"})
    assert r.status_code == 200, r.text
    did = r.json()["id"]
    comp = client.post("/api/compile", json={"text": "Buy when close > the 20 sma"}).json()
    ev = client.post("/api/evaluate", json={"strategy": comp["strategy"], "data": {"source": "dataset", "dataset_id": did}})
    assert ev.status_code == 200
    bad = client.post("/api/datasets", files={"file": ("bad.csv", io.BytesIO(b"a,b\n1,2\n"), "text/csv")})
    assert bad.status_code == 422
    assert client.delete(f"/api/datasets/{did}").status_code == 204
