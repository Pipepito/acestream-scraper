"""Sportarr's native linked provider contract and shared media server API."""
import json
from types import SimpleNamespace

import httpx
import pytest

from tests import test_media_servers
from tests.test_tuner_service import _tv

resolvable_fake_hosts = test_media_servers.resolvable_fake_hosts

ROOT = "/api/v1/media-servers"
BASE = "http://sportarr.lan:1867/sports"
PUBLIC = "http://scraper.lan:8000"
IPTV = "/sports/api/iptv/sources"
EPG = "/sports/api/epg/sources"


class Sportarr:
    def __init__(self):
        self.items = {}
        self.calls = []
        self.failure = None

    def handle(self, request):
        path = request.url.path
        method = request.method
        self.calls.append((method, path))
        assert not request.url.query
        if request.headers.get("X-Api-Key") != "good":
            return httpx.Response(401)
        if self.failure == (method, path):
            return httpx.Response(400, text="private diagnostic with credentials")
        if method == "GET":
            if path == IPTV:
                return httpx.Response(200, json=[])
            return httpx.Response(200, json=self.items[path])
        if method == "DELETE":
            del self.items[path]
            return httpx.Response(204)
        assert method == "POST"
        if path.endswith("/sync"):
            self.items[path.removesuffix("/sync")]["lastUpdated"] = "2026-12-19T10:00:00Z"
            return httpx.Response(200, json={"success": True, "channelCount": 2})
        source_id = 7 if path == IPTV else 13
        key = f"{path}/{source_id}"
        assert key not in self.items
        self.items[key] = dict(json.loads(request.content), id=source_id, isActive=True, channelCount=2)
        return httpx.Response(201, json=self.items[key])


@pytest.fixture
def sportarr(monkeypatch):
    from app.api.endpoints import media_servers
    upstream = Sportarr()
    monkeypatch.setattr(media_servers, "_client_factory", lambda: httpx.Client(transport=httpx.MockTransport(upstream.handle)))
    return upstream


def register(client):
    client.put("/api/v1/config/public_base_url", json={"value": PUBLIC})
    created = client.post(ROOT, json={"kind": "sportarr", "name": "Sports", "base_url": BASE, "api_key": "good"})
    assert created.status_code == 201
    assert created.json()["tuner_mode"] == "m3u" and "api_key" not in created.json()
    return f"{ROOT}/{created.json()['id']}"


def test_sportarr_probe_and_key_scope(client, sportarr):
    url = register(client)
    assert client.post(url + "/test").json()["credentials"] == "ok"
    for extra, expected in [({}, "missing"), ({"api_key": "bad"}, "rejected")]:
        result = client.post(ROOT + "/test", json={"kind": "sportarr", "base_url": BASE, **extra})
        assert result.json()["credentials"] == expected
    assert client.patch(url, json={"base_url": "http://other.lan"}).json()["has_api_key"] is False
    assert client.post(url + "/connect").status_code == 502
    assert not sportarr.items


def test_sportarr_registration_refresh_and_disconnect(client, sportarr):
    url = register(client)
    connected = client.post(url + "/connect").json()
    assert connected["connected"] and connected["last_sync_status"] == "ok" and connected["last_sync_at"]
    playlist = sportarr.items[IPTV + "/7"]
    assert playlist["url"] == PUBLIC + "/tuner/playlist.m3u" and playlist["type"] == "M3U"
    assert playlist["maxStreams"] == 4
    guide = sportarr.items[EPG + "/13"]
    assert guide["url"] == PUBLIC + "/tuner/epg.xml" and guide["iptvSourceId"] == 7
    assert client.post(url + "/connect").status_code == 200
    assert client.post(url + "/refresh").json()["status"] == "ok"
    assert sportarr.calls[-2:] == [("POST", IPTV + "/7/sync"), ("POST", EPG + "/13/sync")]
    state = client.get(url + "/status").json()
    assert state["connected"] and state["channel_count"] == 2 and state["last_result"] == "ok"
    client.put("/api/v1/config/public_base_url", json={"value": "http://changed.lan"})
    assert client.post(url + "/refresh").status_code == 502
    assert "address changed" in client.get(url + "/status").json()["error"]
    guide["iptvSourceId"] = 99
    assert client.post(url + "/disconnect").status_code == 502
    assert len(sportarr.items) == 2
    guide["iptvSourceId"] = 7
    assert not client.post(url + "/disconnect").json()["connected"]
    assert not sportarr.items
    assert client.post(url + "/refresh").status_code == 502


def test_partial_registration_and_failed_guide_retry(client, sportarr):
    url = register(client)
    sportarr.failure = ("POST", EPG)
    error = client.post(url + "/connect")
    assert error.status_code == 502 and "private diagnostic" not in error.text
    sportarr.failure = ("POST", EPG + "/13/sync")
    assert client.post(url + "/connect").status_code == 502
    assert sportarr.calls.count(("POST", IPTV)) == 1
    saved = client.get(ROOT).json()[0]
    assert saved["connected"] and saved["last_sync_status"] == "error"
    assert "private diagnostic" not in saved["last_error"]
    sportarr.failure = None
    assert client.post(url + "/refresh").json()["status"] == "ok"
    assert client.delete(url).status_code == 204
    assert not sportarr.items


def test_sportarr_scheduled_sync_tracks_tuner_filters(db_session, sportarr):
    from app.services.media_servers.service import MediaServerService
    from app.services.tuner_service import TunerService

    service = MediaServerService(db_session, client_factory=lambda: httpx.Client(transport=httpx.MockTransport(sportarr.handle)),
                                 settings_getter=lambda: SimpleNamespace(MEDIA_SERVER_MIN_REFRESH_MINUTES=0))
    server = service.repo.create(kind="sportarr", name="Sports", base_url=BASE, api_key="good", tuner_mode="m3u")
    assert service.sync_if_changed(server) is None
    arena = _tv(db_session, "Arena", 17, streams=[(True, None)])
    _tv(db_session, "News", 18, streams=[(False, None)])
    service.connect(server, PUBLIC)
    assert service.sync_if_changed(server) is None
    tuner = TunerService(db_session)
    tuner.update_settings(only_online=True)
    assert service.sync_if_changed(server).status == "ok"
    playlist = tuner.build_playlist_m3u(tuner.build_lineup(), PUBLIC)
    assert 'tvg-id="Arena.epg"' in playlist and 'tvg-chno="17"' in playlist and 'group-title="Sports"' in playlist
    assert PUBLIC + "/tuner/channel/" in playlist and "News" not in playlist
    arena.category = "Football"
    db_session.commit()
    assert service.sync_if_changed(server).status == "ok"
    service.disconnect(server)
    assert service.sync_if_changed(server) is None


@pytest.mark.parametrize("response", [
    httpx.Response(302, headers={"Location": "https://other.lan/"}),
    httpx.Response(200, text="<html>Login</html>"),
    httpx.Response(200, json={"unexpected": "shape"}),
])
def test_probe_refuses_redirects_and_non_sportarr_responses(db_session, response):
    from app.services.media_servers.base import MediaServerError
    from app.services.media_servers.service import MediaServerService

    def handle(request):
        assert request.url.host == "sportarr.lan"
        return response

    service = MediaServerService(db_session, client_factory=lambda: httpx.Client(
        transport=httpx.MockTransport(handle), follow_redirects=True))
    with pytest.raises(MediaServerError):
        service.test("sportarr", BASE, "good")
