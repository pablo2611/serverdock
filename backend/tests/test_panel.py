import json
import os
import shutil
import sys
import time

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from app import services
from app.config import Settings
from app.main import create_app

PASSWORD = 'correct horse battery'
linux = pytest.mark.skipif(sys.platform != 'linux', reason='needs Linux')


@pytest.fixture
def make(tmp_path):
    def build(**options):
        root = tmp_path / 'root'
        return create_app(Settings(database_path=tmp_path / 'db.sqlite', managed_root=root,
                                   static_dir=tmp_path / 'none', **options)), root
    return build


@pytest.fixture
def panel(make):
    app, root = make()
    with TestClient(app) as client:
        sign_up(app, client)
        yield client, root


def sign_up(app, client):
    r = client.post('/api/setup', json={'code': app.state.setup_code, 'username': 'admin', 'password': PASSWORD})
    assert r.status_code == 200


# Access

def test_setup_needs_the_code_and_happens_once(make):
    app, _ = make()
    with TestClient(app) as client:
        body = {'code': 'guess', 'username': 'x', 'password': PASSWORD}
        assert client.get('/api/session').json() == {'state': 'setup'}
        assert client.post('/api/setup', json=body).status_code == 403
        sign_up(app, client)
        assert client.get('/api/session').json()['state'] == 'signed_in'
        assert client.post('/api/setup', json={**body, 'code': app.state.setup_code}).status_code == 409


def test_every_private_route_rejects_visitors(make):
    app, _ = make(services=['demo'], enable_terminal=True)
    with TestClient(app) as client:
        for method, path in [('GET', '/metrics'), ('GET', '/processes'), ('GET', '/activity'), ('GET', '/files'),
                             ('GET', '/files/content?path=a'), ('GET', '/files/download?path=a'),
                             ('DELETE', '/files?path=a'), ('GET', '/services'), ('POST', '/services/demo'),
                             ('POST', '/files'), ('PATCH', '/files'), ('PUT', '/files/content'),
                             ('POST', '/files/upload'), ('POST', '/password'), ('GET', '/keys'),
                             ('POST', '/keys'), ('DELETE', '/keys/1'), ('GET', '/agents'), ('GET', '/terminals'),
                             ('POST', '/terminals'), ('DELETE', '/terminals/a'), ('POST', '/reboot'),
                             ('GET', '/services/demo/logs')]:
            assert client.request(method, '/api' + path).status_code == 401, path
        for path in ('/api/logs/demo', '/api/terminals/a'):
            with pytest.raises(WebSocketDisconnect), client.websocket_connect(path):
                pass


def test_logout_revokes_the_session(panel):
    client, _ = panel
    token = client.cookies['serverdock_session']
    client.post('/api/logout')
    client.cookies.set('serverdock_session', token)
    assert client.get('/api/files').status_code == 401


def test_login_is_throttled(panel):
    client, _ = panel
    bad = {'username': 'admin', 'password': 'nope'}
    assert [client.post('/api/login', json=bad).status_code for _ in range(6)] == [401] * 5 + [429]
    assert client.post('/api/login', json={**bad, 'password': PASSWORD}).status_code == 429


def test_password_change(panel):
    client, _ = panel
    old = client.cookies['serverdock_session']
    assert client.post('/api/password', json={'current': 'nope', 'password': PASSWORD + '!'}).status_code == 403
    assert client.post('/api/password', json={'current': PASSWORD, 'password': PASSWORD + '!'}).status_code == 200
    assert client.get('/api/files').status_code == 200
    client.cookies.clear()
    client.cookies.set('serverdock_session', old)
    assert client.get('/api/files').status_code == 401
    client.cookies.clear()
    assert client.post('/api/login', json={'username': 'admin', 'password': PASSWORD + '!'}).status_code == 200


def test_other_origins_cannot_make_changes(panel):
    client, root = panel
    body = {'path': '/', 'name': 'a', 'directory': True}
    assert client.post('/api/files', json=body, headers={'origin': 'http://evil.test'}).status_code == 403
    assert not (root / 'a').exists()
    assert client.post('/api/files', json=body, headers={'origin': 'http://testserver'}).status_code == 200


# Host

def test_metrics(panel):
    client, _ = panel
    data = client.get('/api/metrics').json()
    assert data['memory']['total'] > 0 and data['samples']
    assert client.get(f"/api/metrics?since={time.time() + 60}").json()['samples'] == []
    assert client.get('/api/processes').json()


# Files

def test_file_lifecycle(panel):
    client, root = panel
    assert client.post('/api/files', json={'path': '/', 'name': 'bot', 'directory': True}).status_code == 200
    up = lambda **q: client.post('/api/files/upload', params={'path': '/bot', **q}, files={'file': ('a.txt', b'hola')})
    assert up().json() == {'path': '/bot/a.txt'}
    assert up().status_code == 409
    assert up(overwrite=True).status_code == 200

    opened = client.get('/api/files/content', params={'path': '/bot/a.txt'}).json()
    save = {'path': '/bot/a.txt', 'content': 'adiós\n', 'version': opened['version']}
    os.utime(root / 'bot/a.txt', (1, 1))
    assert client.put('/api/files/content', json=save).status_code == 409
    save['version'] = client.get('/api/files/content', params={'path': '/bot/a.txt'}).json()['version']
    assert client.put('/api/files/content', json=save).status_code == 200
    assert client.get('/api/files/download', params={'path': '/bot/a.txt'}).content == 'adiós\n'.encode()

    assert client.patch('/api/files', json={'path': '/bot/a.txt', 'name': 'b.txt'}).json() == {'path': '/bot/b.txt'}
    assert [e['name'] for e in client.get('/api/files?path=/bot').json()['entries']] == ['b.txt']
    assert client.delete('/api/files?path=/bot').status_code == 200
    assert list(root.iterdir()) == []
    assert client.get('/api/activity').json()[0]['action'] == 'file_delete'


@pytest.mark.parametrize('path', ['..', '../db.sqlite', '/a/../../db.sqlite', '..\\db.sqlite'])
def test_paths_outside_the_root_are_refused(panel, path):
    client, root = panel
    for response in (client.get('/api/files', params={'path': path}),
                     client.get('/api/files/download', params={'path': path}),
                     client.delete('/api/files', params={'path': path})):
        assert response.status_code in (400, 403)
    assert (root.parent / 'db.sqlite').exists()


def test_root_itself_cannot_be_deleted(panel):
    client, root = panel
    assert client.delete('/api/files?path=/').status_code == 400
    assert root.exists()


def test_bad_names_and_binary_files(panel):
    client, root = panel
    for name in ('', '..', 'a/b', 'a\\b'):
        assert client.post('/api/files', json={'path': '/', 'name': name, 'directory': False}).status_code == 400
    (root / 'x.bin').write_bytes(b'\xff\xfe\0')
    assert client.get('/api/files/content?path=/x.bin').status_code == 415


def test_failed_upload_keeps_the_old_file(make):
    app, root = make(max_upload_mb=1)
    with TestClient(app) as client:
        sign_up(app, client)
        (root / 'a').write_text('old')
        big = client.post('/api/files/upload?overwrite=true', files={'file': ('a', b'x' * (1024 * 1024 + 1))})
        assert big.status_code == 413
        assert (root / 'a').read_text() == 'old' and len(list(root.iterdir())) == 1


@linux
def test_symlinks_cannot_escape(panel, tmp_path):
    client, root = panel
    outside = tmp_path / 'outside'
    outside.mkdir()
    (outside / 'secret').write_text('s')
    (root / 'link').symlink_to(outside)
    assert client.get('/api/files?path=/link').status_code == 403
    assert client.get('/api/files/download?path=/link/secret').status_code == 403
    assert client.delete('/api/files?path=/link').status_code == 200
    assert (outside / 'secret').exists()


# API keys and MCP

def new_key(client, control):
    key = client.post('/api/keys', json={'name': 'laptop', 'control': control}).json()['key']
    return {'authorization': f'Bearer {key}'}


def test_api_keys(panel):
    client, root = panel
    read, control = new_key(client, False), new_key(client, True)
    assert 'key' not in client.get('/api/keys').json()[0]
    client.cookies.clear()
    body = {'path': '/', 'name': 'a', 'directory': True}
    assert client.get('/api/metrics', headers=read).status_code == 200
    assert client.post('/api/files', json=body, headers=read).status_code == 403
    assert client.post('/api/files', json=body, headers=control).status_code == 200
    latest = client.get('/api/activity', headers=read).json()[0]
    assert (latest['action'], latest['actor']) == ('file_create', 'laptop')
    for method, path in [('GET', '/keys'), ('POST', '/keys'), ('POST', '/password'), ('POST', '/terminals'),
                         ('POST', '/reboot')]:
        assert client.request(method, '/api' + path, headers=control).status_code == 401, path
    assert client.get('/api/metrics', headers={'authorization': 'Bearer sd_nope'}).status_code == 401


def test_deleted_keys_stop_working(panel):
    client, _ = panel
    key = new_key(client, True)
    assert client.delete(f"/api/keys/{client.get('/api/keys').json()[0]['id']}").status_code == 200
    assert client.get('/api/metrics', headers=key).status_code == 401
    assert client.post('/mcp', headers=key, json={}).status_code == 401


def test_mcp_over_http(panel):
    client, root = panel
    read, control = new_key(client, False), new_key(client, True)
    client.cookies.clear()

    def call(key, method, params=None):
        response = client.post('/mcp', json={'jsonrpc': '2.0', 'id': 1, 'method': method, 'params': params or {}}, headers={
            **key, 'accept': 'application/json, text/event-stream', 'mcp-protocol-version': '2025-06-18'})
        assert response.status_code == 200, response.text
        return response.json()['result']

    def tool(key, name, **arguments):
        return call(key, 'tools/call', {'name': name, 'arguments': arguments})

    data = lambda result: json.loads(result['content'][0]['text'])
    names = lambda key: {t['name'] for t in call(key, 'tools/list')['tools']}
    assert 'write_file' not in names(read) and 'server_status' in names(read)
    assert {'write_file', 'control_service', 'delete_path'} <= names(control)

    assert not tool(control, 'write_file', path='/a.txt', content='one').get('isError')
    assert tool(control, 'write_file', path='/a.txt', content='two')['isError']
    opened = data(tool(read, 'read_file', path='/a.txt'))
    assert opened['content'] == 'one'
    assert not tool(control, 'write_file', path='/a.txt', content='two', version=opened['version']).get('isError')
    assert (root / 'a.txt').read_text() == 'two'
    assert tool(read, 'read_file', path='../db.sqlite')['isError']
    assert tool(read, 'read_logs', service='ssh')['isError']
    assert data(tool(read, 'recent_activity'))['activity'][0]['actor'] == 'laptop'


# Services and terminal

def test_parsing():
    status = services.parse_status('x', 'LoadState=loaded\nActiveState=active\nSubState=running\n'
                                        'MemoryCurrent=18446744073709551615\nMainPID=7\nUnitFileState=enabled')
    assert (status['state'], status['memory'], status['pid'], status['enabled']) == ('active', 0, 7, True)
    entry = {'__REALTIME_TIMESTAMP': '1000000', 'PRIORITY': '3', 'MESSAGE': [104, 105]}
    assert services.parse_log(json.dumps(entry).encode()) == {'time': 1.0, 'level': 'error', 'message': 'hi'}
    assert services.parse_log(b'broken') is None


def test_reboot_needs_the_hostname(panel, monkeypatch):
    client, _ = panel
    calls = []

    async def reboot():
        calls.append(1)
        return True, ''
    monkeypatch.setattr(services, 'available', lambda: True)
    monkeypatch.setattr(services, 'reboot', reboot)
    assert client.post('/api/reboot', json={'hostname': 'nope'}).status_code == 400
    name = client.get('/api/metrics').json()['hostname']
    assert client.post('/api/reboot', json={'hostname': name}).status_code == 200 and calls == [1]


def test_only_listed_services(make):
    app, _ = make(services=['demo'])
    with TestClient(app) as client:
        sign_up(app, client)
        assert client.post('/api/services/ssh', json={'action': 'stop'}).status_code == 403
    with pytest.raises(ValueError):
        make(services=['--help'])


def test_terminal_is_off_by_default(panel):
    client, _ = panel
    assert client.post('/api/terminals', json={'program': 'shell'}).status_code == 403


@linux
def test_terminal_survives_the_browser(make):
    app, root = make(enable_terminal=True)
    (root / 'bot').mkdir()

    def read_until(socket, text):
        output = b''
        while text not in output:
            output += socket.receive_bytes()
        return output

    with TestClient(app) as client:
        sign_up(app, client)
        assert client.post('/api/terminals', json={'program': 'shell', 'folder': '/../..'}).status_code == 403
        id = client.post('/api/terminals', json={'program': 'shell', 'folder': '/bot'}).json()['id']
        with client.websocket_connect(f'/api/terminals/{id}') as socket:
            socket.send_text(json.dumps({'size': [90, 30]}))
            socket.send_text(json.dumps({'input': 'stty size; pwd; echo sum=$((40+2))\n'}))
            output = read_until(socket, b'sum=42')
            assert b'30 90' in output and str(root / 'bot').encode() in output
        assert [t['id'] for t in client.get('/api/terminals').json()] == [id]
        with client.websocket_connect(f'/api/terminals/{id}') as socket:
            read_until(socket, b'sum=42')  # history is replayed
            socket.send_text(json.dumps({'input': 'exit\n'}))
            with pytest.raises(WebSocketDisconnect) as closed:
                while True:
                    socket.receive_bytes()
            assert closed.value.code == 4404
        assert client.get('/api/terminals').json() == []
        id = client.post('/api/terminals', json={'program': 'shell'}).json()['id']
        client.delete(f'/api/terminals/{id}')
        assert client.get('/api/terminals').json() == []


@pytest.mark.skipif(not os.getenv('TEST_AGENTS'), reason='set TEST_AGENTS to download and install both agents')
@pytest.mark.parametrize('agent', ['claude', 'codex'])
def test_agent_installs_and_opens(make, agent):
    app, _ = make(enable_terminal=True)
    with TestClient(app) as client:
        sign_up(app, client)
        id = client.post('/api/terminals', json={'program': f'install-{agent}'}).json()['id']
        with client.websocket_connect(f'/api/terminals/{id}') as socket, pytest.raises(WebSocketDisconnect):
            while True:
                socket.receive_bytes()
        found = {a['id']: a for a in client.get('/api/agents').json()['agents']}[agent]
        assert found['installed'] and found['version']
        id = client.post('/api/terminals', json={'program': agent}).json()['id']
        with client.websocket_connect(f'/api/terminals/{id}') as socket:
            assert socket.receive_bytes()


@pytest.mark.skipif(not os.getenv('TEST_SYSTEMD_SERVICE') or not shutil.which('systemctl'),
                    reason='set TEST_SYSTEMD_SERVICE to a disposable service')
def test_real_service(make):
    name = os.environ['TEST_SYSTEMD_SERVICE']
    app, _ = make(services=[name])
    with TestClient(app) as client:
        sign_up(app, client)
        for action, state in (('start', 'active'), ('restart', 'active')):
            result = client.post(f'/api/services/{name}', json={'action': action}).json()
            assert result['ok'], result['output']
            assert result['service']['state'] == state
        assert abs(client.get('/api/services').json()['services'][0]['since'] - time.time()) < 30
        for action, enabled in (('enable', True), ('disable', False)):
            result = client.post(f'/api/services/{name}', json={'action': action}).json()
            assert result['ok'], result['output']
            assert result['service']['enabled'] is enabled
        assert client.get(f'/api/services/{name}/logs?lines=5').json()
        with client.websocket_connect(f'/api/logs/{name}') as socket:
            assert socket.receive_json()['message']
        assert client.post(f'/api/services/{name}', json={'action': 'stop'}).json()['service']['state'] == 'inactive'
