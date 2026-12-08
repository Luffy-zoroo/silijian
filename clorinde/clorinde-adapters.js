/*!
 * Clorinde Adapters v1.0.0
 * 通用对话模型适配层：把任意对话接口归一成形象能吃的 { text, emotion }。
 *
 * 用法：
 *   const responder = ClorindeAdapters.openai({ baseURL: 'http://127.0.0.1:8000/v1', model: 'xxx' });
 *   avatar.setResponder(responder);
 *
 * 内置：
 *   openai()  —— 一切 OpenAI 兼容接口（vLLM / Ollama / LM Studio / one-api / Dify / FastGPT / 各家云 API）
 *   ollama()  —— Ollama 原生 /api/chat
 *   custom()  —— 你自己写的任意函数
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ClorindeAdapters = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var EMO_TAG = /^\s*<<emo:([a-zA-Z]+)>>\s*/;

  /* ---------------- 人设模板 ----------------
     关键就一句：要求模型在回复开头标情绪，其余由你改。 */
  var SYSTEM_PROMPT =
    '你正在扮演一个角色，和用户对话。\n\n' +
    '要求：\n' +
    '1. 回复简短，1~3 句，不超过 70 个汉字。不要列清单、不要写小标题、不要用 emoji。\n' +
    '2. 每条回复必须以情绪标记开头，格式严格如下（标记后直接接正文，不换行）：\n' +
    '   <<emo:xxx>>\n' +
    '   可选值：neutral / smile / soft / cold / surprised / sad\n' +
    '3. 情绪要和内容一致：平静用 neutral，温和用 smile 或 soft，冷淡审视用 cold，' +
    '   意外用 surprised，低落用 sad。\n\n' +
    '示例：\n<<emo:smile>>你来晚了。不过，场子不会因为谁迟到就等谁。';

  function normalize(name) {
    if (window.ClorindeCore && window.ClorindeCore.resolveEmotion) {
      return window.ClorindeCore.resolveEmotion(name);
    }
    var ok = { neutral: 1, smile: 1, soft: 1, cold: 1, surprised: 1, sad: 1 };
    var n = String(name || '').toLowerCase().trim();
    return ok[n] ? n : 'neutral';
  }

  /* ---------------- 情绪推断 ----------------
     模型没标标记时，用关键词兜底。宁可保守，不乱给表情。 */
  function inferEmotion(text) {
    var t = String(text || '');
    if (!t) return 'neutral';

    var score = { smile: 0, soft: 0, cold: 0, surprised: 0, sad: 0 };

    if (/[哈嘿呵]|笑|太好了|当然|乐意|欢迎|荣幸/.test(t)) score.smile += 2;
    if (/[!！]|吧[。！]?$/.test(t)) score.smile += 1;

    if (/抱歉|可惜|遗憾|没办法|算了|唉|罢了/.test(t)) score.soft += 2;
    if (/或许|也许|大概|可能吧/.test(t)) score.soft += 1;

    if (/拒绝|不行|不可以|规则|必须|审判|决斗|代价|后果/.test(t)) score.cold += 2;
    if (/[。]$/.test(t) && t.length < 20) score.cold += 1;

    if (/[?？]|意外|没想到|竟然|居然|怎么会/.test(t)) score.surprised += 2;

    if (/难过|伤心|失去|离开|再也|遗憾.*不/.test(t)) score.sad += 2;

    var best = 'neutral', bv = 1;   // 阈值 1，低于就当平静
    for (var k in score) {
      if (score[k] > bv) { bv = score[k]; best = k; }
    }
    return best;
  }

  /* ---------------- 统一出口 ----------------
     把原始回复拆成 { text, emotion }。优先用模型自己标的标记。 */
  function parse(raw) {
    var s = String(raw || '').trim();
    var m = s.match(EMO_TAG);
    if (m) {
      return { text: s.replace(EMO_TAG, '').trim(), emotion: normalize(m[1]) };
    }
    return { text: s, emotion: inferEmotion(s) };
  }

  function buildMessages(system, history, userText) {
    var msgs = [];
    if (system) msgs.push({ role: 'system', content: system });
    (history || []).forEach(function (h) {
      if (h && h.role && h.content) msgs.push({ role: h.role, content: String(h.content) });
    });
    msgs.push({ role: 'user', content: String(userText) });
    return msgs;
  }

  /* =========================================================
     OpenAI 兼容（覆盖绝大多数开源项目）
     baseURL 常见值：
       vLLM / LM Studio / one-api  http://127.0.0.1:8000/v1
       Ollama 的兼容层            http://127.0.0.1:11434/v1
       Dify                      https://api.dify.ai/v1
     ========================================================= */
  function openai(cfg) {
    cfg = cfg || {};
    var base = String(cfg.baseURL || 'https://api.openai.com/v1').replace(/\/+$/, '');
    var url = base + '/chat/completions';
    var model = cfg.model || 'gpt-4o-mini';
    var sys = cfg.system !== undefined ? cfg.system : SYSTEM_PROMPT;
    var stream = cfg.stream !== false;

    return async function (userText, history, onDelta) {
      var body = {
        model: model,
        messages: buildMessages(sys, history, userText),
        temperature: cfg.temperature != null ? cfg.temperature : 0.9,
        max_tokens: cfg.maxTokens || 400,
        stream: stream
      };
      if (cfg.extra) Object.assign(body, cfg.extra);

      var headers = { 'Content-Type': 'application/json' };
      if (cfg.apiKey) headers['Authorization'] = 'Bearer ' + cfg.apiKey;
      if (cfg.headers) Object.assign(headers, cfg.headers);

      var res = await fetch(url, { method: 'POST', headers: headers, body: JSON.stringify(body) });
      if (!res.ok) {
        var t = await res.text();
        throw new Error('HTTP ' + res.status + ': ' + t.slice(0, 200));
      }

      // 非流式
      if (!stream) {
        var j = await res.json();
        var txt = (j.choices && j.choices[0] && j.choices[0].message
                   && j.choices[0].message.content) || '';
        return parse(txt);
      }

      // 流式：SSE
      var reader = res.body.getReader();
      var dec = new TextDecoder();
      var buf = '', full = '';

      while (true) {
        var chunk = await reader.read();
        if (chunk.done) break;
        buf += dec.decode(chunk.value, { stream: true });
        var i;
        while ((i = buf.indexOf('\n')) >= 0) {
          var line = buf.slice(0, i).trim();
          buf = buf.slice(i + 1);
          if (!line || line.charAt(0) === ':') continue;
          if (line.indexOf('data:') !== 0) continue;
          var d = line.slice(5).trim();
          if (!d || d === '[DONE]') continue;
          try {
            var o = JSON.parse(d);
            var c = o.choices && o.choices[0] && o.choices[0].delta
                    && (o.choices[0].delta.content || '');
            if (c) { full += c; if (onDelta) onDelta(c, full); }
          } catch (e) { /* 忽略半截 JSON */ }
        }
      }
      return parse(full);
    };
  }

  /* =========================================================
     Ollama 原生接口（/api/chat，返回 NDJSON 而不是 SSE）
     ========================================================= */
  function ollama(cfg) {
    cfg = cfg || {};
    var base = String(cfg.baseURL || 'http://127.0.0.1:11434').replace(/\/+$/, '');
    var url = base + '/api/chat';
    var sys = cfg.system !== undefined ? cfg.system : SYSTEM_PROMPT;

    return async function (userText, history, onDelta) {
      var res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: cfg.model || 'qwen2.5',
          messages: buildMessages(sys, history, userText),
          stream: true,
          options: { temperature: cfg.temperature != null ? cfg.temperature : 0.9 }
        })
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);

      var reader = res.body.getReader();
      var dec = new TextDecoder();
      var buf = '', full = '';

      while (true) {
        var chunk = await reader.read();
        if (chunk.done) break;
        buf += dec.decode(chunk.value, { stream: true });
        var i;
        while ((i = buf.indexOf('\n')) >= 0) {
          var line = buf.slice(0, i).trim();
          buf = buf.slice(i + 1);
          if (!line) continue;
          try {
            var o = JSON.parse(line);
            var c = o.message && o.message.content;
            if (c) { full += c; if (onDelta) onDelta(c, full); }
            if (o.done) return parse(full);
          } catch (e) {}
        }
      }
      return parse(full);
    };
  }

  /* =========================================================
     自定义：任何你能拿到文本的函数都能包进来
     fn(userText, history) => string | {text, emotion} | Promise<...>
     ========================================================= */
  function custom(fn, opts) {
    opts = opts || {};
    return async function (userText, history, onDelta) {
      var r = await fn(userText, history);
      var out;
      if (typeof r === 'string') out = opts.rawText ? { text: r, emotion: opts.emotion || inferEmotion(r) } : parse(r);
      else out = { text: (r && r.text) || '', emotion: normalize((r && r.emotion) || 'neutral') };
      if (onDelta && out.text) onDelta(out.text, out.text);
      return out;
    };
  }

  return {
    version: '1.0.0',
    openai: openai,
    ollama: ollama,
    custom: custom,
    parse: parse,
    inferEmotion: inferEmotion,
    SYSTEM_PROMPT: SYSTEM_PROMPT
  };
});
