"""Sportarr's native IPTV and linked XMLTV source APIs."""
from __future__ import annotations

from urllib.parse import urlsplit

import httpx

from .base import MediaServerAuthError, MediaServerError, MediaServerUnreachable, guard

PROVIDER_NAME = "IPTV (AceStream Scraper)"
IPTV = "/api/iptv/sources"
EPG = "/api/epg/sources"
PLAYLIST = "/tuner/playlist.m3u"
GUIDE = "/tuner/epg.xml"


class SportarrClient:
    def __init__(self, base_url: str, api_key: str | None, client: httpx.Client):
        self.base = base_url.rstrip("/")
        self.headers = {"X-Api-Key": api_key} if api_key else {}
        self.http = client

    def _request(self, method: str, path: str, payload: dict | None = None):
        if not self.headers and not (method == "GET" and path == IPTV):
            raise MediaServerAuthError("Enter the Sportarr API key from Settings > General.")
        guard(urlsplit(self.base).hostname or "")
        try:
            response = self.http.request(method, self.base + path, headers=self.headers,
                                         json=payload, follow_redirects=False)
        except (httpx.HTTPError, UnicodeError) as exc:
            raise MediaServerUnreachable("Sportarr did not answer. Check the address and API key.") from exc
        if response.status_code in (401, 403):
            raise MediaServerAuthError("Sportarr requires a valid API key from Settings > General.")
        if method == "DELETE" and response.status_code in (204, 404):
            return None
        if not response.is_success:
            # Upstream errors can echo URLs, credentials or other server data.
            if path.endswith("/sync"):
                resource = "playlist" if path.startswith(IPTV) else "guide"
                message = f"Sportarr could not load the {resource}. Check the public address and tuner access."
            elif method == "POST" and path == IPTV:
                message = "Sportarr could not add the playlist. Check for an existing provider with the same URL."
            else:
                message = "Sportarr could not access the IPTV provider or guide. Check the server address and API version."
            raise MediaServerError(response.status_code, f"{message} (HTTP {response.status_code})")
        try:
            data = response.json()
        except ValueError:
            data = None
        if not isinstance(data, list if path == IPTV and method == "GET" else dict):
            raise MediaServerError(None, "Unexpected Sportarr response. Check the address and API version.")
        return data

    def probe(self) -> None:
        self._request("GET", IPTV)

    def create(self, path: str, payload: dict) -> str:
        source = self._request("POST", path, payload)
        source_id = source.get("id")
        if type(source_id) is not int or source_id <= 0:
            raise MediaServerError(None, "Sportarr did not return a source ID.")
        return str(source_id)

    def source(self, path: str, source_id: str | None, expected: dict) -> dict:
        if not source_id or not source_id.isascii() or not source_id.isdecimal():
            raise MediaServerError(None, "Connect Sportarr before refreshing.")
        data = self._request("GET", f"{path}/{source_id}")
        if data.get("id") != int(source_id) or any(data.get(k) != v for k, v in expected.items()):
            raise MediaServerError(None, "Sportarr source changed. Check the public address and IPTV provider.")
        return data

    def sync(self, path: str, source_id: str) -> None:
        data = self._request("POST", f"{path}/{source_id}/sync")
        if (path == EPG and data.get("success") is not True) or type(data.get("channelCount")) is not int:
            raise MediaServerError(None, "Sportarr could not sync the playlist or guide. Check tuner access.")

    def delete(self, path: str, source_id: str) -> None:
        self._request("DELETE", f"{path}/{source_id}")

    def playlist(self, source_id: str | None, public: str = "") -> dict:
        item = self.source(IPTV, source_id, {"type": "M3U", "name": PROVIDER_NAME})
        url = item.get("url")
        if not isinstance(url, str) or not url.endswith(PLAYLIST) or (public and url != public + PLAYLIST):
            raise MediaServerError(None, "Sportarr playlist address changed. Check the public address.")
        return item

    def guide(self, source_id: str | None, playlist: dict) -> dict:
        return self.source(EPG, source_id, {
            "iptvSourceId": playlist["id"],
            "url": playlist["url"].removesuffix(PLAYLIST) + GUIDE,
        })

    def disconnect(self, playlist_id: str, guide_id: str | None) -> None:
        # Validate both registrations before deleting either. Never remove a
        # user's existing provider just because it has the same URL.
        playlist = self.playlist(playlist_id)
        if guide_id:
            try:
                self.guide(guide_id, playlist)
            except MediaServerError as exc:
                if exc.status_code != 404:
                    raise
            else:
                self.delete(EPG, guide_id)
        self.delete(IPTV, playlist_id)
