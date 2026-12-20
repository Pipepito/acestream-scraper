"""Exercise Outpace's real HTTP adapter with owned media inside a disposable image."""
import asyncio
from contextlib import contextmanager
import json
import os
import subprocess
from http.client import HTTPConnection
from pathlib import Path
from threading import Thread
import time
import urllib.error
import urllib.request
from urllib.parse import urljoin

from app.models.models import AcestreamChannel
from app.config.database import SessionLocal
from app.services.channel_status_service import ChannelStatusService
from app.services.engine_client import EngineClient

RUN = Path('/run/acestream-scraper')


@contextmanager
def broadcast(port):
    """Feed the repository's two-second A/V sample to this daemon's own broadcast."""
    # Push raw TS to the native ingest route. Pulling from a loopback HTTP
    # source would require relaxing Outpace's network policy.
    args = ['/opt/ffmpeg/bin/ffmpeg', '-v', 'error', '-re', '-stream_loop', '-1',
            '-i', '/app/tests/docker/fixtures/sample-h264-ac3.m2ts',
            '-c', 'copy', '-muxrate', '5M', '-f', 'mpegts', 'pipe:1']
    conn = HTTPConnection('127.0.0.1', port, timeout=10)
    with subprocess.Popen(args, stdout=subprocess.PIPE) as encoder:
        def push():
            try:
                while chunk := encoder.stdout.read(188 * 64):
                    conn.send(f'{len(chunk):x}\r\n'.encode() + chunk + b'\r\n')
            except (BrokenPipeError, ConnectionResetError):
                return

        conn.putrequest('PUT', '/broadcast/smoke')
        conn.putheader('Transfer-Encoding', 'chunked')
        conn.putheader('Content-Type', 'video/mp2t')
        conn.endheaders()
        worker = Thread(target=push)
        worker.start()
        try:
            with conn.getresponse() as response:
                assert response.status == 200, response.status
                yield json.load(response)['content_id']
        finally:
            encoder.kill()
            worker.join()
            conn.close()


def main():
    if os.environ.get('OUTPACE_ACE_PEERS') != '127.0.0.1:8621,127.0.0.1:8622':
        raise RuntimeError('Use the disposable loopback-only test configuration in wiki/Docker.md.')
    # Complete first-run setup only in the disposable test installation.
    from app.repositories.access_repository import AccessRepository
    access = AccessRepository()
    if access.state()[0] == 'pending':
        access.bootstrap('', '', False)
    base = 'http://127.0.0.1:6878'
    for port in (6878, 6880):
        with urllib.request.urlopen(f'http://127.0.0.1:{port}/webui/api/service?method=get_version', timeout=5) as r:
            assert json.load(r)['result']['version'] == '1.5.1'
    try:
        urllib.request.urlopen(base + '/search?query=smoke', timeout=5)
    except urllib.error.HTTPError as error:
        assert error.code == 404
    else:
        raise AssertionError('Review search support for this version')

    try:
        urllib.request.urlopen('http://127.0.0.1:8000/api/v1/search?query=smoke', timeout=5)
    except urllib.error.HTTPError as error:
        assert error.code == 501 and json.load(error)['error']['code'] == 'SEARCH_CATALOGUE_UNSUPPORTED'
    else:
        raise AssertionError('The app must identify the missing catalogue')

    with broadcast(6878) as content_id, EngineClient(base) as engine:
        with urllib.request.urlopen(f'http://127.0.0.1:8000/tuner/stream/{content_id}.ts', timeout=30) as relay:
            assert relay.read(188)[0] == 0x47
        a, b = engine.start(content_id), engine.start(content_id)
        assert a.command_url != b.command_url
        with urllib.request.urlopen(a.playback_url, timeout=60) as first, urllib.request.urlopen(b.playback_url, timeout=60) as second:
            assert first.read(188)[0] == second.read(188)[0] == 0x47
            first.close()
            engine.stop(a)
            assert second.read(188)[0] == 0x47
        engine.stop(b)
        for session in (a, b):
            with urllib.request.urlopen(session.stat_url, timeout=5) as r:
                assert json.load(r)['error']
        api = 'http://127.0.0.1:8000/api/v1/player/sessions'
        request = urllib.request.Request(api, data=json.dumps({'content_id': content_id}).encode(),
                                         headers={'Content-Type': 'application/json'})
        with urllib.request.urlopen(request, timeout=10) as r:
            player = json.load(r)
        resource = f"{api}/{player['id']}"
        try:
            deadline = time.monotonic() + 60
            while time.monotonic() < deadline:
                with urllib.request.urlopen(resource, timeout=5) as r:
                    if json.load(r)['hls_ready']:
                        break
                time.sleep(1)
            playlist_url = 'http://127.0.0.1:8000' + player['playlist_url']
            with urllib.request.urlopen(playlist_url, timeout=5) as r:
                segment = next(line for line in r.read().decode().splitlines() if line and not line.startswith('#'))
            with urllib.request.urlopen(urljoin(playlist_url, segment), timeout=5) as r:
                assert r.read(188)[0] == 0x47
        finally:
            with urllib.request.urlopen(urllib.request.Request(resource, method='DELETE'), timeout=10):
                pass
    with broadcast(6880) as content_id, SessionLocal() as db:
        service = ChannelStatusService(db)
        assert service._get_engine_url() == 'http://127.0.0.1:6880'
        result = asyncio.run(service.check_channel_status(AcestreamChannel(id=content_id, name='Smoke'), persist=False))
        assert result['is_online'], result
    assert Path('/var/lib/outpace/identity.seed').read_bytes() != Path('/var/lib/outpace-check/identity.seed').read_bytes()
    playback_pid = (RUN / 'acestream.pid').read_text()
    old_checker = (RUN / 'acestream-check.pid').read_text()
    os.kill(int(old_checker), 9)
    deadline = time.monotonic() + 45
    while time.monotonic() < deadline:
        checker = RUN / 'acestream-check.pid'
        if checker.exists() and checker.read_text() != old_checker:
            try:
                with urllib.request.urlopen('http://127.0.0.1:6880/healthz', timeout=2) as r:
                    assert r.status == 200
                break
            except OSError:
                pass
        time.sleep(1)
    else:
        raise AssertionError('Checker failed to recover')
    assert (RUN / 'acestream.pid').read_text() == playback_pid
    print('Verified tuner MPEG-TS, web-player HLS, two playback readers, isolated media check, checker restart and catalogue limitation.')


if __name__ == '__main__':
    main()
