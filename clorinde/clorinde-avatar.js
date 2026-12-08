/*!
 * <clorinde-avatar> v1.0.0
 * 把克洛琳德封装成一个 Web Component：一行标签接入任意网页。
 *
 *   <script src="clorinde.core.js"></script>
 *   <script src="clorinde-avatar.js"></script>
 *   <clorinde-avatar src="assets/char_bust.png" mode="chat" api-key="sk-..."></clorinde-avatar>
 *
 * 编程接口：
 *   avatar.say('台词', { emotion: 'smile' })
 *   await avatar.ask('你好')
 *   avatar.setEmotion('cold')
 *   avatar.setResponder(fn)      // 换成你自己的后端
 *   avatar.addEventListener('clorinde:reply', fn)
 */
(function () {
  'use strict';
  if (!window.ClorindeCore) {
    console.error('[clorinde-avatar] 需要先引入 clorinde.core.js');
    return;
  }

  var SYS_DEFAULT =
    '你是《原神》中的克洛琳德（Clorinde），枫丹廷的决斗代理人。\n\n' +
    '说话风格：冷静、克制、简洁。通常 1~3 句，总长不超过 70 个汉字。' +
    '语气平稳偏冷，偶尔带一丝冷幽默或轻微调侃，绝不热情洋溢、不卖萌。' +
    '不用 emoji，不列清单，不用括号写动作。自称"我"，称对方为"你"。\n\n' +
    '每条回复必须以情绪标记开头，格式严格如下（标记后直接接正文，不加换行）：\n' +
    '<<emo:xxx>>\n' +
    '可选值：neutral、smile、soft、cold、surprised、sad\n\n' +
    '示例：\n<<emo:smile>>你来晚了。不过，决斗场不会因为谁迟到就等谁。';

  var EMO_RE = /^\s*<<emo:([a-zA-Z]+)>>\s*/;

  var CSS = `
  :host{
    --cl-gold:#c9a44c;
    --cl-gold-dim:#8a7333;
    --cl-text:#e8e4dc;
    --cl-dim:#9aa3b8;
    display:inline-flex;
    flex-direction:column;
    align-items:center;
    position:relative;
    font-family:"PingFang SC","Microsoft YaHei",system-ui,sans-serif;
    -webkit-font-smoothing:antialiased;
  }
  :host([hidden]){display:none}
  .wrap{position:relative;display:flex;flex-direction:column;align-items:center;width:100%;height:100%}
  canvas{display:block;height:100%;width:auto;filter:drop-shadow(0 18px 44px rgba(0,0,0,.5))}
  .plate{
    position:absolute;top:0;left:0;right:0;
    padding:12px 0 26px;
    text-align:center;pointer-events:none;white-space:nowrap;z-index:2;
    background:linear-gradient(to bottom,
      rgba(8,11,20,.88) 0%, rgba(8,11,20,.62) 42%, rgba(8,11,20,.18) 78%, rgba(8,11,20,0) 100%);
  }
  .plate .n{
    font-family:"Songti SC","STSong",serif;
    font-size:clamp(15px,1.7vw,22px);letter-spacing:.4em;text-indent:.4em;
    color:#f0e6cf;text-shadow:0 2px 14px rgba(0,0,0,.75);
  }
  .plate .s{font-size:9px;letter-spacing:.42em;text-indent:.42em;color:var(--cl-gold-dim);margin-top:3px}
  /* chat chrome */
  .dock{
    width:100%;max-width:820px;margin-top:10px;
    display:flex;flex-direction:column;gap:8px;
  }
  .log{
    max-height:180px;overflow-y:auto;display:flex;flex-direction:column;gap:7px;padding:2px;
    scrollbar-width:thin;scrollbar-color:rgba(201,164,76,.3) transparent;
  }
  .log::-webkit-scrollbar{width:5px}
  .log::-webkit-scrollbar-thumb{background:rgba(201,164,76,.28);border-radius:3px}
  .msg{max-width:88%;line-height:1.7;font-size:13.5px;white-space:pre-wrap;word-break:break-word}
  .msg.c{
    align-self:flex-start;color:#f2eee6;padding:9px 14px;
    background:rgba(16,22,38,.86);
    border:1px solid rgba(201,164,76,.22);border-left:2px solid var(--cl-gold);
    border-radius:2px 10px 10px 2px;
  }
  .msg.u{
    align-self:flex-end;color:#cfd6e6;padding:7px 13px;
    background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.08);
    border-radius:10px 2px 2px 10px;
  }
  .msg.s{align-self:center;font-size:11.5px;color:var(--cl-dim);padding:3px 8px}
  .caret{display:inline-block;width:2px;height:1em;vertical-align:-2px;background:var(--cl-gold);margin-left:2px;animation:clb 1s steps(1) infinite}
  @keyframes clb{50%{opacity:0}}
  .composer{display:flex;gap:8px}
  input{
    flex:1;min-height:40px;padding:10px 13px;font:inherit;font-size:13.5px;color:var(--cl-text);
    background:rgba(9,13,24,.8);border:1px solid rgba(201,164,76,.22);border-radius:9px;outline:none;
  }
  input::placeholder{color:#5c6478}
  input:focus{border-color:rgba(201,164,76,.6)}
  button{
    min-width:48px;height:40px;padding:0 15px;font:inherit;font-size:13px;font-weight:600;
    letter-spacing:.06em;color:#1a1408;background:linear-gradient(180deg,#e0c074,#b8913c);
    border:none;border-radius:9px;cursor:pointer;transition:filter .15s,transform .12s;
  }
  button:hover{filter:brightness(1.08)}
  button:active{transform:scale(.96)}
  button:disabled{opacity:.45;cursor:default}
  `;

  function el(tag, cls) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    return e;
  }

  class ClorindeAvatar extends HTMLElement {
    static get observedAttributes() {
      return ['api-key', 'model', 'persona', 'name', 'subtitle', 'mouths'];
    }

    constructor() {
      super();
      this._history = [];
      this._busy = false;
      this._responder = null;
      this._booted = false;
    }

    connectedCallback() {
      if (this._booted) return;
      this._booted = true;
      this._render();
    }

    disconnectedCallback() {
      if (this._stage) { this._stage.destroy(); this._stage = null; }
    }

    attributeChangedCallback(k, a, b) {
      if (a === b) return;
      if (k === 'name' && this._nameEl) this._nameEl.textContent = b || '克洛琳德';
      if (k === 'subtitle' && this._subEl) this._subEl.textContent = b || 'Clorinde · Champion Duelist';
    }

    /* ---------------- 内部渲染 ---------------- */
    _render() {
      var mode = this.getAttribute('mode') || 'chat';
      var root = this.attachShadow({ mode: 'open' });

      var style = document.createElement('style');
      style.textContent = CSS;
      root.appendChild(style);

      var wrap = el('div', 'wrap');

      // 名牌（chat 模式才显示）
      if (mode !== 'bare') {
        var plate = el('div', 'plate');
        this._nameEl = el('div', 'n');
        this._nameEl.textContent = this.getAttribute('name') || '克洛琳德';
        this._subEl = el('div', 's');
        this._subEl.textContent = this.getAttribute('subtitle') || 'Clorinde · Champion Duelist';
        plate.appendChild(this._nameEl);
        plate.appendChild(this._subEl);
        wrap.appendChild(plate);
      }

      var cv = document.createElement('canvas');
      cv.style.height = this.getAttribute('height') || (mode === 'bare' ? '100%' : 'min(62vh,520px)');
      wrap.appendChild(cv);

      // 聊天区
      if (mode === 'chat') {
        var dock = el('div', 'dock');
        var log = el('div', 'log');
        this._logEl = log;
        var comp = el('div', 'composer');
        var inp = document.createElement('input');
        inp.type = 'text';
        inp.placeholder = this.getAttribute('placeholder') || '说点什么…（Enter 发送）';
        var btn = document.createElement('button');
        btn.textContent = '发送';
        comp.appendChild(inp);
        comp.appendChild(btn);
        dock.appendChild(log);
        dock.appendChild(comp);
        wrap.appendChild(dock);

        this._inp = inp;
        this._btn = btn;

        var self = this;
        btn.addEventListener('click', function () { self.ask(inp.value); });
        inp.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); self.ask(inp.value); }
        });
      }

      root.appendChild(wrap);

      // 挂载引擎
      this._stage = ClorindeCore.mount(cv, {
        src: this.getAttribute('src') || 'assets/char_bust_2x.png',
        eyesSrc: this.getAttribute('eyes-src') || undefined,
        mouthSrc: this.getAttribute('mouth-src') || undefined,
        mouths: this.getAttribute('mouths') || undefined,
        followPointer: this.getAttribute('follow-pointer') !== 'false'
      });
      var st = this._stage;
      st.on('ready', function () { self._dispatch('clorinde:ready', st.size); });
      st.on('emotion', function (e) { self._dispatch('clorinde:emotion', e); });
      st.on('error', function (e) { self._dispatch('clorinde:error', { message: e.message }); });

      if (mode === 'chat') {
        setTimeout(function () {
          self._log('c', self.getAttribute('greeting') || '你来了。我是克洛琳德，枫丹的决斗代理人。\n有话直说——我不太擅长寒暄。');
        }, 500);
      }
    }

    _dispatch(name, detail) {
      this.dispatchEvent(new CustomEvent(name, { detail: detail, bubbles: true, composed: true }));
    }

    _log(role, text) {
      if (!this._logEl) return null;
      var d = el('div', 'msg ' + role);
      d.textContent = text;
      this._logEl.appendChild(d);
      this._logEl.scrollTop = this._logEl.scrollHeight;
      return d;
    }

    /* ---------------- 公开 API ---------------- */

    /** 让形象说出这句话（只驱动嘴/表情，不发请求） */
    say(text, opts) {
      if (!this._stage) return 0;
      var d = this._stage.say(text, opts);
      return d;
    }

    setEmotion(name) {
      if (this._stage) this._stage.setEmotion(name);
      return this;
    }

    blink() {
      if (this._stage) this._stage.blink();
      return this;
    }

    look(nx, ny) {
      if (this._stage) this._stage.look(nx, ny);
      return this;
    }

    getState() {
      return this._stage ? this._stage.getState() : null;
    }

    /** 注入你自己的回复源，替代内置 DeepSeek。
     *  fn: async (userText, history) => { text, emotion } | string
     */
    setResponder(fn) {
      this._responder = typeof fn === 'function' ? fn : null;
      return this;
    }

    clearHistory() {
      this._history = [];
      if (this._logEl) this._logEl.innerHTML = '';
      return this;
    }

    /** 发一句话并等待回复。返回 { text, emotion } */
    async ask(text) {
      text = (text || '').trim();
      if (!text || this._busy || !this._stage) return null;

      if (this._inp) this._inp.value = '';
      this._busy = true;
      if (this._btn) this._btn.disabled = true;

      this._log('u', text);
      this._history.push({ role: 'user', content: text });
      this._dispatch('clorinde:user', { text: text });

      var bubble = this._log('c', '');
      bubble.innerHTML = '<span class="caret"></span>';

      try {
        var result;

        if (this._responder) {
          // 外部 responder：支持流式（第三个参数是 onDelta）
          var self2 = this;
          var acc = '';
          var streamed = false;
          var r = await this._responder(text, this._history.slice(0, -1), function (delta, full) {
            streamed = true;
            acc = (full != null) ? full : (acc + delta);
            var shownNow = acc.replace(EMO_RE, '');
            if (shownNow.indexOf('<<') >= 0) shownNow = shownNow.slice(0, shownNow.indexOf('<<'));
            if (bubble) {
              bubble.textContent = shownNow;
              bubble.appendChild(el('span', 'caret'));
              if (self2._logEl) self2._logEl.scrollTop = self2._logEl.scrollHeight;
            }
            if (delta && self2._stage) self2._stage.append(delta);
          });
          result = (typeof r === 'string')
            ? { text: r, emotion: 'neutral' }
            : { text: (r && r.text) || acc.replace(EMO_RE, ''), emotion: (r && r.emotion) || 'neutral' };
          bubble.textContent = result.text;
          this._lastStreamed = streamed;
        } else {
          result = await this._streamLLM(text, bubble);
        }

        result.text = (result.text || '').trim();
        this._history.push({ role: 'assistant', content: result.text });

        if (result.emotion) this._stage.setEmotion(result.emotion);
        if (result.text && !this._lastStreamed) this._stage.say(result.text, { emotion: result.emotion });
        this._lastStreamed = false;

        this._dispatch('clorinde:reply', result);
        return result;

      } catch (err) {
        if (bubble && bubble.parentNode) bubble.remove();
        this._log('s', '出错了：' + (err && err.message ? err.message : err));
        this._history.pop();
        this._dispatch('clorinde:error', { message: String(err && err.message || err) });
        return null;
      } finally {
        this._busy = false;
        if (this._btn) this._btn.disabled = false;
      }
    }

    /* ---------------- 内置 DeepSeek 流式 ---------------- */
    async _streamLLM(userText, bubble) {
      var key = this.getAttribute('api-key') || localStorage.getItem('clorinde.deepseek.key') || '';
      if (!key) throw new Error('未配置 API Key（给 <clorinde-avatar> 加 api-key 属性）');

      var model = this.getAttribute('model') || 'deepseek-chat';
      var sys = this.getAttribute('persona') || SYS_DEFAULT;
      var self = this;

      var res = await fetch('https://api.deepseek.com/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key },
        body: JSON.stringify({
          model: model,
          stream: true,
          temperature: 1.0,
          max_tokens: 400,
          messages: [{ role: 'system', content: sys }].concat(this._history.slice(-12))
        })
      });

      if (!res.ok) {
        var t = await res.text();
        throw new Error('HTTP ' + res.status + ' ' + t.slice(0, 160));
      }

      var reader = res.body.getReader();
      var dec = new TextDecoder();
      var buf = '', raw = '', shown = '', emoDone = false, emotion = 'neutral';

      while (true) {
        var chunk = await reader.read();
        if (chunk.done) break;
        buf += dec.decode(chunk.value, { stream: true });
        var i;
        while ((i = buf.indexOf('\n')) >= 0) {
          var line = buf.slice(0, i).trim();
          buf = buf.slice(i + 1);
          if (line.indexOf('data:') !== 0) continue;
          var d = line.slice(5).trim();
          if (!d || d === '[DONE]') continue;
          try {
            var j = JSON.parse(d);
            var c = j.choices && j.choices[0] && j.choices[0].delta && j.choices[0].delta.content;
            if (c) { raw += c; paint(); }
          } catch (_) {}
        }
      }

      function paint() {
        if (!emoDone) {
          var m = raw.match(EMO_RE);
          if (m) { emotion = ClorindeCore.resolveEmotion(m[1]); emoDone = true; self._stage.setEmotion(emotion); }
          else if (raw.length > 14 && raw.charAt(0) !== '<') emoDone = true;
        }
        shown = raw.replace(EMO_RE, '');
        if (!emoDone && shown.indexOf('<<') >= 0) shown = shown.slice(0, shown.indexOf('<<'));
        if (bubble) {
          bubble.textContent = shown;
          var c2 = el('span', 'caret');
          bubble.appendChild(c2);
          if (self._logEl) self._logEl.scrollTop = self._logEl.scrollHeight;
        }
      }

      if (bubble) bubble.textContent = shown;
      return { text: shown, emotion: emotion };
    }
  }

  if (!customElements.get('clorinde-avatar')) {
    customElements.define('clorinde-avatar', ClorindeAvatar);
  }
})();
