"""Finding an order by any part of its number."""
from .conftest import order_payload


def make(client, seed, mobile):
    r = client.post("/api/public/orders", json=order_payload(seed["products"], qty=(1, 0, 0), mobile=mobile))
    assert r.status_code == 201, r.get_json()
    return r.get_json()["data"]


def test_search_by_part_of_number(client, seed):
    a = make(client, seed, "9444444401")
    b = make(client, seed, "9444444402")
    ref_a = a["order_ref"]
    r = client.get("/api/public/orders/search", query_string={"q": ref_a[-6:]})
    assert r.status_code == 200
    assert [o["order_ref"] for o in r.get_json()["data"]] == [ref_a]
    # the common part (prefix + date) finds both, newest first
    r = client.get("/api/public/orders/search", query_string={"q": ref_a[:-6]})
    assert [o["order_ref"] for o in r.get_json()["data"]] == [b["order_ref"], ref_a]
    # lower case and missing dashes still work
    r = client.get("/api/public/orders/search", query_string={"q": ref_a.replace("-", "").lower()})
    assert [o["order_ref"] for o in r.get_json()["data"]] == [ref_a]
    # nothing found is an empty list, not an error
    assert client.get("/api/public/orders/search", query_string={"q": "ZZZZ9"}).get_json()["data"] == []
    # results carry no personal details
    item = client.get("/api/public/orders/search", query_string={"q": ref_a[-6:]}).get_json()["data"][0]
    assert set(item) <= {"id", "order_ref", "status", "delivery_status", "delivery_date", "total_cans", "created_at"}


def test_search_needs_three_characters(client, seed):
    for q in ("", "L", "1-"):
        r = client.get("/api/public/orders/search", query_string={"q": q})
        assert r.status_code == 422 and r.get_json()["error"]["code"] == "SEARCH_TOO_SHORT"


def test_regex_characters_are_not_special(client, seed):
    make(client, seed, "9444444401")
    r = client.get("/api/public/orders/search", query_string={"q": ".*.*.*"})
    assert r.status_code == 422


def test_order_by_number_is_read_only_and_private(client, seed):
    o = make(client, seed, "9444444401")
    r = client.get(f"/api/public/orders/by-number/{o['order_ref'].lower()}")
    assert r.status_code == 200
    v = r.get_json()["data"]
    assert v["order_ref"] == o["order_ref"] and v["read_only"] is True
    assert v["payment"] is None and v["show_payment"] is False and v["cancellable"] is False
    assert v["customer"]["mobile"] is None
    assert "tracking_token_hash" not in v and "tracking_token" not in v
    assert v["address"] == {"city": "Jaipur"} or set(v["address"]) == {"city"}
    assert client.get("/api/public/orders/by-number/LE-NOPE").status_code == 404
