#!/usr/bin/env python3
"""Bầu Cua Lab — "Nhờ AI lớn đọc": nhận ảnh, hỏi Claude qua Hermes (tài khoản Claude của Hoon), trả JSON 3 mặt.

POST /api/read  header X-Code: <mã truy cập>  body JSON {"image": "data:image/jpeg;base64,..."}
GET  /api/ping  → {"ok": true}
Mã truy cập ở .secrets/ai.json: {"codes": ["..."], "daily_limit": null}  (null = không giới hạn lượt)
"""
import base64, json, os, re, subprocess, sys, tempfile, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CFG = json.load(open(os.path.join(ROOT, '.secrets', 'ai.json')))
ORIGINS = {'https://baucua.tanninh.id.vn', 'http://127.0.0.1:8123', 'http://localhost:8123'}
FACES = ['bau', 'cua', 'tom', 'ca', 'ga', 'nai']
LOCK = threading.Lock()
USAGE = {'day': '', 'n': 0}
HERMES = os.path.expanduser('~/.local/bin/hermes')
PROMPT = ('Ảnh chụp bát bầu cua sau khi mở (có thể chụp xiên). Thường có 3 viên xúc xắc; mỗi mặt là một con: '
          'bau (quả bầu), cua, tom (tôm), ca (cá), ga (gà), nai. Đọc MẶT HƯỚNG LÊN TRÊN của từng viên, '
          'không đọc mặt bên. Chỉ trả về đúng một JSON, không giải thích ngoài JSON: '
          '{"dice":[{"face":"cua","x":0.31,"y":0.52,"size":0.12,"conf":0.9}],"note":"ghi chú ngắn tiếng Việt"} '
          'trong đó x,y là tâm mặt trên theo tỉ lệ chiều rộng/chiều cao ảnh (0-1), size là cạnh viên theo tỉ lệ chiều rộng ảnh, '
          'conf là độ chắc 0-1. Viên bị che/không rõ thì vẫn liệt kê với conf thấp. Không thấy xúc xắc thì dice rỗng.')


def ask(path):
    env = dict(os.environ, HOME=os.path.expanduser('~'))
    for attempt in range(2):
        r = subprocess.run([HERMES, 'chat', '--oneshot', '-Q', '-q', PROMPT, '--image', path, '-t', 'todo'],
                           capture_output=True, text=True, timeout=150, env=env)
        out = r.stdout
        m = re.search(r'\{.*"dice".*\}', out, re.S)
        if m:
            try:
                d = json.loads(m.group(0))
                dice = []
                for x in d.get('dice', [])[:6]:
                    f = str(x.get('face', '')).lower().strip()
                    if f not in FACES:
                        continue
                    dice.append({'face': FACES.index(f), 'x': float(x.get('x', .5)), 'y': float(x.get('y', .5)),
                                 'size': float(x.get('size', .12) or .12), 'conf': float(x.get('conf', .5))})
                return {'dice': dice, 'note': str(d.get('note', ''))[:300]}
            except (ValueError, TypeError):
                pass
        time.sleep(2)
    raise RuntimeError('AI không trả lời đúng dạng, thử lại sau')


class H(BaseHTTPRequestHandler):
    def cors(self):
        o = self.headers.get('Origin', '')
        if o in ORIGINS:
            self.send_header('Access-Control-Allow-Origin', o)
            self.send_header('Vary', 'Origin')
            self.send_header('Access-Control-Allow-Headers', 'Content-Type, X-Code')
            self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')

    def reply(self, code, obj):
        b = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(b)))
        self.cors(); self.end_headers(); self.wfile.write(b)

    def do_OPTIONS(self):
        self.send_response(204); self.cors(); self.end_headers()

    def do_GET(self):
        if self.path.startswith('/api/ping'):
            return self.reply(200, {'ok': True})
        self.reply(404, {'error': 'not found'})

    def do_POST(self):
        if not self.path.startswith('/api/read'):
            return self.reply(404, {'error': 'not found'})
        if self.headers.get('X-Code', '') not in CFG['codes']:
            return self.reply(401, {'error': 'Sai mã truy cập'})
        n = int(self.headers.get('Content-Length') or 0)
        if n > 4_000_000:
            return self.reply(413, {'error': 'Ảnh quá lớn'})
        try:
            img = json.loads(self.rfile.read(n))['image']
            raw = base64.b64decode(img.split(',', 1)[-1])
            assert raw[:3] == b'\xff\xd8\xff' or raw[:8] == b'\x89PNG\r\n\x1a\n'
        except Exception:
            return self.reply(400, {'error': 'Ảnh không hợp lệ'})
        day = time.strftime('%Y-%m-%d')
        if USAGE['day'] != day:
            USAGE.update(day=day, n=0)
        lim = CFG.get('daily_limit')
        if lim and USAGE['n'] >= lim:
            return self.reply(429, {'error': 'Hết lượt AI hôm nay'})
        if not LOCK.acquire(timeout=120):
            return self.reply(503, {'error': 'AI đang bận, thử lại sau'})
        try:
            USAGE['n'] += 1
            with tempfile.NamedTemporaryFile(suffix='.jpg', dir=os.environ.get('TMPDIR')) as f:
                f.write(raw); f.flush()
                t = time.time(); res = ask(f.name)
            res['ms'] = int((time.time() - t) * 1000)
            if lim: res['left'] = lim - USAGE['n']
            self.reply(200, res)
        except Exception as e:
            self.reply(502, {'error': str(e)[:200]})
        finally:
            LOCK.release()

    def log_message(self, fmt, *a):
        sys.stderr.write('%s %s\n' % (time.strftime('%H:%M:%S'), fmt % a))


if __name__ == '__main__':
    port = int(sys.argv[sys.argv.index('--port') + 1]) if '--port' in sys.argv else 8103
    ThreadingHTTPServer(('127.0.0.1', port), H).serve_forever()
