#!/usr/bin/env python3
"""
Clorinde Bridge Server —— 让别人用 HTTP 调用这个形象。

启动：
    python server.py                # 默认 http://127.0.0.1:8770
    python server.py --port 9000
    set DEEPSEEK_API_KEY=sk-xxx && python server.py   # 让 /api/ask 能用

接口：
    GET  /                     角色页面
    GET  /api/state            当前状态
    POST /api/say              让形象说话      {"text":"...","emotion":"smile"}
    POST /api/emotion          只换表情        {"emotion":"cold"}
    POST /api/act              眨眼/转头       {"action":"blink"} / {"action":"look","nx":0.5,"ny":0}
    POST /api/ask              走大模型拿回复并演出来  {"text":"...","history":[]}
    GET  /api/events           SSE 事件流（页面订阅它）

curl 示例：
    curl -X POST http://127.0.0.1:8770/api/say \
         -H "Content-Type: application/json" \
         -d "{\"text\":\"决斗，开始。\",\"emotion\":\"cold\"}"
"""
import json
import os
import sys
import time
import threading
import urllib.request
import urllib.error
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from socketserver import ThreadingMixIn

ROOT = os.path.dirname(os.path.abspath(__file__))
STATE = {"emotion": "neutral", "text": "", "speaking": False, "ts": 0}
CLIENTS = []           # SSE 订阅者
LOCK = threading.Lock()

SYSTEM_PROMPT = (
    "你是《原神》中的克洛琳德（Clorinde），枫丹廷的决斗代理人。\n"
    "说话风格：冷静、克制、简洁。通常 1~3 句，总长不超过 70 个汉字。"
    "语气平稳偏冷，偶尔带一丝冷幽默，绝不热情洋溢、不卖萌。"
    "不用 emoji，不列清单，不用括号写动作。自称\"我\"，称对方为\"你\"。\n"
    "每条回复必须以情绪标记开头，格式严格：<<emo:xxx>>，"
    "xxx 取 neutral / smile / soft / cold / surprised / sad 之一，标记后直接接正文。"
)


def broadcast(event):
    """把一条指令推给所有已连接的页面。"""
    payload = "data: " + json.dumps(event, ensure_ascii=False) + "\n\n"
    with LOCK:
        dead = []
        for q in CLIENTS:
            try:
                q.append(payload)
            except Exception:
                dead.append(q)
        for q in dead:
            CLIENTS.remove(q)
    return len(CLIENTS)


def call_llm(user_text, history=None):
    """调用 DeepSeek，返回 (text, emotion)。没有 key 就返回本地兜底。"""
    key = os.environ.get("DEEPSEEK_API_KEY", "").strip()
    if not key:
        return ("（未配置 DEEPSEEK_API_KEY，这句只是占位。）" + user_text[:20], "neutral")

    msgs = [{"role": "system", "content": SYSTEM_PROMPT}]
    for h in (history or [])[-10:]:
        if h.get("role") in ("user", "assistant") and h.get("content"):
            msgs.append({"role": h["role"], "content": h["content"]})
    msgs.append({"role": "user", "content": user_text})

    body = json.dumps({
        "model": os.environ.get("DEEPSEEK_MODEL", "deepseek-chat"),
        "messages": msgs,
        "temperature": 1.0,
        "max_tokens": 400,
        "stream": False,
    }).encode("utf-8")

    req = urllib.request.Request(
        "https://api.deepseek.com/chat/completions",
        data=body,
        headers={"Content-Type": "application/json", "Authorization": "Bearer " + key},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=60) as r:
        data = json.loads(r.read().decode("utf-8"))
    raw = data["choices"][0]["message"]["content"].strip()

    emo, text = "neutral", raw
    if raw.startswith("<<emo:"):
        end = raw.find(">>")
        if end > 0:
            emo = raw[6:end].strip()
            text = raw[end + 2:].strip()
    return (text, emo)


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def log_message(self, fmt, *args):
        sys.stderr.write("[%s] %s\n" % (time.strftime("%H:%M:%S"), fmt % args))

    # ---------- helpers ----------
    def _json(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(body)

    def _body(self):
        n = int(self.headers.get("Content-Length") or 0)
        if not n:
            return {}
        try:
            return json.loads(self.rfile.read(n).decode("utf-8"))
        except Exception:
            return {}

    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.end_headers()

    # ---------- routes ----------
    def do_GET(self):
        path = self.path.split("?")[0]
        if path == "/api/state":
            return self._json(STATE)
        if path == "/api/events":
            return self._sse()
        if path in ("/", "/index.html"):
            self.path = "/index.html"
        return super().do_GET()

    def do_POST(self):
        path = self.path.split("?")[0]
        body = self._body()

        if path == "/api/say":
            text = str(body.get("text", ""))[:500]
            emo = str(body.get("emotion", "neutral"))
            ev = {"type": "say", "text": text, "emotion": emo,
                  "duration": body.get("duration")}
            STATE.update(emotion=emo, text=text, speaking=True, ts=time.time())
            n = broadcast(ev)
            return self._json({"ok": True, "sent_to": n, "event": ev})

        if path == "/api/emotion":
            emo = str(body.get("emotion", "neutral"))
            STATE.update(emotion=emo, ts=time.time())
            n = broadcast({"type": "emotion", "emotion": emo})
            return self._json({"ok": True, "sent_to": n})

        if path == "/api/act":
            act = str(body.get("action", "blink"))
            ev = {"type": "act", "action": act}
            if act == "look":
                ev.update(nx=body.get("nx", 0), ny=body.get("ny", 0))
            n = broadcast(ev)
            return self._json({"ok": True, "sent_to": n, "event": ev})

        if path == "/api/ask":
            text = str(body.get("text", "")).strip()
            if not text:
                return self._json({"error": "text 不能为空"}, 400)
            try:
                reply, emo = call_llm(text, body.get("history"))
            except urllib.error.HTTPError as e:
                return self._json({"error": "上游返回 %s" % e.code}, 502)
            except Exception as e:
                return self._json({"error": "调用失败: %s" % e}, 502)

            STATE.update(emotion=emo, text=reply, speaking=True, ts=time.time())
            broadcast({"type": "say", "text": reply, "emotion": emo})
            return self._json({"ok": True, "text": reply, "emotion": emo})

        return self._json({"error": "unknown endpoint"}, 404)

    # ---------- SSE ----------
    def _sse(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Connection", "keep-alive")
        self.end_headers()

        q = []
        with LOCK:
            CLIENTS.append(q)
        try:
            self.wfile.write(b"data: {\"type\":\"hello\"}\n\n")
            self.wfile.flush()
            last_ping = time.time()
            while True:
                if q:
                    while q:
                        self.wfile.write(q.pop(0).encode("utf-8"))
                    self.wfile.flush()
                elif time.time() - last_ping > 15:
                    self.wfile.write(b": ping\n\n")
                    self.wfile.flush()
                    last_ping = time.time()
                time.sleep(0.05)
        except (BrokenPipeError, ConnectionResetError, OSError):
            pass
        finally:
            with LOCK:
                if q in CLIENTS:
                    CLIENTS.remove(q)


def main():
    port = 8770
    if "--port" in sys.argv:
        port = int(sys.argv[sys.argv.index("--port") + 1])
    host = "127.0.0.1"

    srv = ThreadingHTTPServer((host, port), Handler)
    srv.daemon_threads = True
    key_state = "已配置" if os.environ.get("DEEPSEEK_API_KEY") else "未配置（/api/ask 会返回占位文本）"

    print("")
    print("  Clorinde Bridge")
    print("  ---------------------------------------")
    print("  页面      http://%s:%d/" % (host, port))
    print("  说话接口  POST http://%s:%d/api/say" % (host, port))
    print("  对话接口  POST http://%s:%d/api/ask" % (host, port))
    print("  API Key   %s" % key_state)
    print("  ---------------------------------------")
    print("  --------------------------------")
    print("  Ctrl+C 停止")
    print("")

    if "--no-browser" not in sys.argv:
        try:
            import webbrowser
            threading.Timer(1.0, lambda: webbrowser.open("http://%s:%d/" % (host, port))).start()
        except Exception:
            pass

    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\n已停止")
        srv.shutdown()


if __name__ == "__main__":
    main()
