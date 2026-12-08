/*!
 * Clorinde Core v1.0.0
 * 一个可复用的 2.5D 角色驱动引擎（眨眼 / 呼吸 / 口型 / 头部跟随 / 情绪）
 * 不依赖任何第三方库，UMD 封装，可直接 <script> 引入。
 *
 * 用法：
 *   const c = ClorindeCore.mount(canvasEl, { src: 'assets/char_bust.png' });
 *   c.say('台词', { emotion: 'smile' });
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ClorindeCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var VERSION = '1.0.0';

  /* ---------------- 素材几何（基于 1012×1368 半身像实测，2 倍采样） ---------------- */
  var DEFAULT_FACE = {
    W: 1012, H: 1368,
    cutY: 576,      // 脖子：上下两段切分线 = 头部旋转圆心
    pivotX: 480,    // 头部旋转圆心 x
    eyeTop: 390,    // 眼睛上缘（参考）
    eyeBottom: 444,
    eyeLayerTop: 384,     // 闭眼图层覆盖范围（裁切动画的起点）
    eyeLayerBottom: 458,
    headX0: 378,    // 头部活动区域（边界落在发丝内部，避免露出接缝）
    headX1: 598,
    headY1: 604,
    headFeather: 18, // 边界羽化像素
    mouthTop: 496,  // 唇线 y
    mouthWidth: 54,
    mouthMax: 14,   // 最大张口高度（像素）
    mouthBox: { x: 434, y: 494, w: 62, h: 22 },  // 嘴部图层包围盒
  };

  /* ---------------- 情绪表 ---------------- */
  var EMOTIONS = {
    neutral:   { eye: 1.00, rot: 0.000, lift: 0.0,  blinkRate: 1.0 },
    smile:     { eye: 0.88, rot: -0.010, lift: -0.6, blinkRate: 1.0 },
    soft:      { eye: 0.84, rot: -0.006, lift: 0.7,  blinkRate: 1.15 },
    cold:      { eye: 0.76, rot: 0.014, lift: 0.0,  blinkRate: 0.85 },
    surprised: { eye: 1.00, rot: 0.000, lift: -2.6, blinkRate: 2.2 },
    sad:       { eye: 0.80, rot: -0.004, lift: 2.0, blinkRate: 1.3 }
  };

  var EMO_ALIAS = {
    happy: 'smile', joy: 'smile', gentle: 'soft', tender: 'soft',
    serious: 'cold', angry: 'cold', calm: 'neutral', normal: 'neutral',
    shock: 'surprised', surprise: 'surprised', upset: 'sad', down: 'sad'
  };

  function resolveEmotion(name) {
    if (!name) return 'neutral';
    var n = String(name).toLowerCase().trim();
    if (EMOTIONS[n]) return n;
    if (EMO_ALIAS[n] && EMOTIONS[EMO_ALIAS[n]]) return EMO_ALIAS[n];
    return 'neutral';
  }

  function loadImage(src) {
    return new Promise(function (res, rej) {
      var im = new Image();
      im.onload = function () { res(im); };
      im.onerror = function () { rej(new Error('图片加载失败: ' + src)); };
      im.src = src;
    });
  }

  /* =========================================================
     mount
     ========================================================= */
  function mount(canvas, opts) {
    opts = opts || {};
    var face = Object.assign({}, DEFAULT_FACE, opts.face || {});
    var W = face.W, H = face.H;

    var ctx = canvas.getContext('2d');
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    if (!canvas.style.aspectRatio) canvas.style.aspectRatio = W + '/' + H;
    ctx.scale(dpr, dpr);

    /* 头部单独渲染用的离屏画布 + 羽化遮罩 */
    var off = document.createElement('canvas');
    off.width = W * dpr; off.height = H * dpr;
    var offCtx = off.getContext('2d');
    offCtx.scale(dpr, dpr);

    var maskCv = document.createElement('canvas');
    maskCv.width = W * dpr; maskCv.height = H * dpr;
    (function buildMask() {
      var mc = maskCv.getContext('2d');
      mc.scale(dpr, dpr);
      var fe = face.headFeather;
      var x0 = face.headX0 + fe, x1 = face.headX1 - fe;
      var y1 = face.headY1 - fe * 0.6;
      mc.save();
      try { mc.filter = 'blur(' + (fe * 0.55) + 'px)'; } catch (e) {}
      mc.fillStyle = '#fff';
      mc.fillRect(x0, -fe * 2, x1 - x0, y1 + fe * 2);
      mc.restore();
      // 再叠一层不带模糊的核心区，保证中心完全不透明
      mc.fillStyle = '#fff';
      mc.fillRect(x0 + fe * 0.8, 0, (x1 - x0) - fe * 1.6, y1 - fe * 0.8);
    })();

    var anim = {
      t: 0,
      breath: 0,
      rot: 0, rotT: 0,
      lift: 0, liftT: 0,
      lookX: 0, lookXT: 0,
      eyeOpen: 1, emoEye: 1,
      blinkPhase: -1, blinkT: 0, blinkWait: 1.6, blinkDur: 0.13,
      mouth: 0, mouthT: 0, mouthTick: 0,
      mouthW: 1, mouthWT: 1,
      script: null, scriptIdx: 0, scriptT: 0, pauseT: 0,
      speaking: false,
      emotion: 'neutral',
      speakUntil: 0
    };

    var imgs = { base: null, eyes: null, mouth: null, mouthSet: null };
    var ready = false;
    var dead = false;
    var listeners = {};
    var rafId = 0;
    var last = performance.now();

    function emit(name, detail) {
      (listeners[name] || []).forEach(function (fn) {
        try { fn(detail); } catch (e) { console.error(e); }
      });
    }

    /* ---------- 绘制 ---------- */
    function drawEyes(c) {
      var k = 1 - anim.eyeOpen;
      if (k <= 0.015 || !imgs.eyes) return;
      var top = face.eyeLayerTop;
      var span = face.eyeLayerBottom - face.eyeLayerTop;
      c.save();
      c.beginPath();
      c.rect(0, top, W, span * Math.min(1, k) + 0.6);
      c.clip();
      c.drawImage(imgs.eyes, 0, 0, W, H);
      c.restore();
    }

    function drawMouth(c) {
      var m = anim.mouth;
      if (m < 0.03) return;

      // 多嘴型图层：按张开度在相邻两档之间交叉淡化
      if (imgs.mouthSet) {
        var stops = ['closed', 'round', 'open'];
        var ks = [0.0, 0.52, 1.0];
        var i = 0;
        for (var j = 0; j < ks.length - 1; j++) {
          if (m >= ks[j] && m <= ks[j + 1]) { i = j; break; }
          i = ks.length - 2;
        }
        var a = imgs.mouthSet[stops[i]];
        var b = imgs.mouthSet[stops[i + 1]];
        var t = (m - ks[i]) / Math.max(0.001, ks[i + 1] - ks[i]);
        c.save();
        if (a) { c.globalAlpha = 1; c.drawImage(a, 0, 0, W, H); }
        if (b && t > 0.02) { c.globalAlpha = Math.min(1, t * 1.25); c.drawImage(b, 0, 0, W, H); }
        c.globalAlpha = 1;
        c.restore();
        return;
      }

      // 单图层：顶部固定，向下拉伸。小张口淡入，避免和原唇线叠成双线
      if (!imgs.mouth) return;
      var mh = anim.mouth;
      if (mh < 0.14) return;
      var alpha = Math.min(1, (mh - 0.14) / 0.13);
      var b2 = face.mouthBox;
      var ws = anim.mouthW;
      // 等比缩小（不是压扁），纵向略多拉一点，避免上下边缘叠成双线
      var sc = 0.30 + 0.72 * mh;
      var dw = b2.w * sc * ws;
      var dh = b2.h * sc * 1.25;
      var dx = b2.x + (b2.w - dw) / 2;
      c.save();
      c.globalAlpha = alpha;
      c.drawImage(imgs.mouth, b2.x, b2.y, b2.w, b2.h, dx, b2.y + 2, dw, dh);
      c.restore();
    }

    function draw() {
      if (!ready || dead) return;
      var breathS = 1 + anim.breath * 0.006;
      var breathSy = 1 + anim.breath * 0.011;
      var rot = anim.rot, lift = anim.lift, lookX = anim.lookX;

      ctx.clearRect(0, 0, W, H);
      ctx.save();
      // 呼吸：整体以底部中心轻微缩放
      ctx.translate(W / 2, H);
      ctx.scale(breathS, breathSy);
      ctx.translate(-W / 2, -H);

      /* --- 1. 整张原图（不动的基准层） --- */
      ctx.drawImage(imgs.base, 0, 0, W, H);

      /* --- 2. 头部层：在离屏画布上旋转，再用羽化遮罩叠回来 --- */
      offCtx.clearRect(0, 0, W, H);
      offCtx.save();
      offCtx.translate(face.pivotX, face.cutY);
      offCtx.rotate(rot);
      offCtx.translate(-face.pivotX - lookX, -face.cutY - lift);
      offCtx.drawImage(imgs.base, 0, 0, W, H);
      drawEyes(offCtx);
      drawMouth(offCtx);
      offCtx.restore();

      // 遮罩：只保留头部区域，边缘羽化
      offCtx.globalCompositeOperation = 'destination-in';
      offCtx.drawImage(maskCv, 0, 0, W, H);
      offCtx.globalCompositeOperation = 'source-over';

      ctx.drawImage(off, 0, 0, W, H);

      ctx.restore();
    }

    /* ---------- 主循环 ---------- */
    function loop(now) {
      if (dead) return;
      var dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      anim.t += dt;

      anim.breath = Math.sin(anim.t * 1.05) * 0.5 + 0.5;

      var ease = Math.min(1, dt * 5.5);
      anim.rot += (anim.rotT - anim.rot) * ease;
      anim.lift += (anim.liftT - anim.lift) * ease;
      anim.lookX += (anim.lookXT - anim.lookX) * Math.min(1, dt * 4.2);

      /* 眨眼 */
      var emo = EMOTIONS[anim.emotion] || EMOTIONS.neutral;
      anim.emoEye = emo.eye;
      if (anim.blinkPhase < 0) {
        anim.blinkT += dt * (emo.blinkRate || 1);
        if (anim.blinkT > anim.blinkWait) { anim.blinkPhase = 0; anim.blinkT = 0; }
        anim.eyeOpen = anim.emoEye;
      } else {
        anim.blinkPhase += dt;
        var p = Math.min(1, anim.blinkPhase / anim.blinkDur);
        anim.eyeOpen = 1 - Math.sin(p * Math.PI) * 0.98;
        if (p >= 1) {
          anim.blinkPhase = -1; anim.blinkT = 0;
          anim.blinkWait = 1.3 + Math.random() * 3.4;
          anim.eyeOpen = anim.emoEye;
          emit('blink');
        }
      }

      /* 口型 */
      var speaking = anim.speaking || (anim.speakUntil > 0 && now < anim.speakUntil);
      if (anim.speakUntil > 0 && now >= anim.speakUntil) {
        anim.speakUntil = 0;
        emit('speakend');
      }

      var PAUSE = /[。！？…，、；：,.!?;:]/;
      if (speaking) {
        // 按字符推进，只为在标点处插停顿
        if (anim.script && anim.script.length) {
          anim.scriptT -= dt;
          if (anim.scriptT <= 0) {
            var ch = anim.script[anim.scriptIdx++] || '';
            if (PAUSE.test(ch)) anim.pauseT = 0.15 + Math.random() * 0.11;
            else if (/\s/.test(ch)) anim.pauseT = 0.05;
            anim.scriptT = 0.062 + Math.random() * 0.052;
            if (anim.scriptIdx >= anim.script.length) anim.script = null;
          }
        }
        if (anim.pauseT > 0) {
          anim.pauseT -= dt;
          anim.mouthT = 0;
          anim.mouthWT = 1;
        } else {
          // 连续波形：三段正弦叠加，形成有韵律的起伏，而不是随机跳
          var tt = anim.t * 10.5;
          var v = 0.50 + 0.26 * Math.sin(tt)
                        + 0.13 * Math.sin(tt * 2.37 + 1.1)
                        + 0.07 * Math.sin(tt * 4.11 + 2.4);
          anim.mouthT = Math.max(0.16, Math.min(1.0, v));
          anim.mouthWT = 1 - 0.24 * anim.mouthT;
        }
      } else {
        anim.mouthT = 0;
        anim.mouthWT = 1;
      }
      anim.mouth += (anim.mouthT - anim.mouth) * Math.min(1, dt * 26);
      anim.mouthW += (anim.mouthWT - anim.mouthW) * Math.min(1, dt * 18);

      draw();
      rafId = requestAnimationFrame(loop);
    }

    /* ---------- 公开 API ---------- */
    var api = {
      version: VERSION,
      get ready() { return ready; },
      get size() { return { width: W, height: H }; },

      /** 说话：只驱动口型，不负责显示文字 */
      say: function (text, o) {
        o = o || {};
        if (o.emotion) api.setEmotion(o.emotion);
        var str = String(text || '');
        var len = str.length;
        var dur = o.duration != null ? o.duration
                : Math.max(700, Math.min(30000, len * (o.msPerChar || 105)));
        anim.script = str.split('');
        anim.scriptIdx = 0;
        anim.scriptT = 0;
        anim.speakUntil = performance.now() + dur;
        anim.speaking = true;
        setTimeout(function () { anim.speaking = false; }, dur);
        emit('say', { text: str, duration: dur, emotion: anim.emotion });
        return dur;
      },

      /** 流式追加文本：边收字边动嘴，用于接流式对话模型 */
      append: function (text) {
        var str = String(text || '');
        if (!str) return api;
        var chars = str.split('');
        anim.script = (anim.script || []).concat(chars);
        anim.speaking = true;
        anim.speakUntil = performance.now() + 4000;   // 每追加一段就续命
        if (anim.pauseT > 0 && chars.length > 2) anim.pauseT = 0;
        return api;
      },

      /** 手动开关说话状态（接真实 TTS 时用） */
      setSpeaking: function (on) {
        anim.speaking = !!on;
        if (!on) { anim.speakUntil = 0; anim.script = null; anim.pauseT = 0; }
        return api;
      },

      /** 直接设定张口程度 0~1 */
      setMouth: function (v) { anim.mouthT = Math.max(0, Math.min(1, +v || 0)); return api; },

      /** 情绪：neutral / smile / soft / cold / surprised / sad */
      setEmotion: function (name) {
        var e = resolveEmotion(name);
        anim.emotion = e;
        var cfg = EMOTIONS[e];
        anim.rotT = cfg.rot;
        if (cfg.lift) {
          anim.liftT = cfg.lift;
          clearTimeout(api._liftTimer);
          api._liftTimer = setTimeout(function () { anim.liftT = 0; }, 1500);
        }
        emit('emotion', e);
        return api;
      },

      getEmotion: function () { return anim.emotion; },

      /** 主动眨眼 */
      blink: function () {
        if (anim.blinkPhase < 0) { anim.blinkPhase = 0; anim.blinkT = 0; }
        return api;
      },

      /** 头部朝向：nx/ny 为 -1~1 */
      look: function (nx, ny) {
        anim.rotT = Math.max(-1, Math.min(1, +nx || 0)) * 0.022;
        anim.lookXT = Math.max(-1, Math.min(1, +nx || 0)) * 2.6;
        anim.liftT = Math.max(-1, Math.min(1, +(ny || 0))) * 2.2;
        return api;
      },

      /** 一次性读取当前状态，方便外部同步 */
      getState: function () {
        return {
          emotion: anim.emotion,
          speaking: anim.speaking || anim.speakUntil > 0,
          eyeOpen: anim.eyeOpen,
          mouth: anim.mouth,
          headRot: anim.rot
        };
      },

      on: function (name, fn) {
        (listeners[name] = listeners[name] || []).push(fn);
        return api;
      },
      off: function (name, fn) {
        var arr = listeners[name];
        if (!arr) return api;
        var i = arr.indexOf(fn);
        if (i >= 0) arr.splice(i, 1);
        return api;
      },

      destroy: function () {
        dead = true;
        anim.speaking = false;
        cancelAnimationFrame(rafId);
        if (api._unbind) api._unbind();
        listeners = {};
      }
    };

    /* ---------- 异步载入素材 ---------- */
    var baseSrc = opts.src || 'assets/char_bust_2x.png';
    var eyesSrc = opts.eyesSrc || baseSrc.replace(/[^/]*$/, 'char_eyes_closed_2x.png');
    var mouthSrc = opts.mouthSrc || baseSrc.replace(/[^/]*$/, 'char_mouth_open_2x.png');
    var mouthsOpt = opts.mouthLayers || null;
    if (!mouthsOpt && opts.mouths) {
      var mp = String(opts.mouths);
      mouthsOpt = {
        closed: mp + 'closed.png',
        half: mp + 'half.png',
        round: mp + 'round.png',
        open: mp + 'open.png'
      };
    }
    var dirOf = function (s) { return s.replace(/[^/]*$/, ''); };
    var mouthDir = dirOf(baseSrc);

    var tasks = [
      loadImage(baseSrc),
      loadImage(eyesSrc).catch(function () { return null; }),
      loadImage(mouthSrc).catch(function () { return null; })
    ];

    var mouthKeys = null;
    if (mouthsOpt) {
      mouthKeys = ['closed', 'half', 'round', 'open'];
      mouthKeys.forEach(function (k) {
        tasks.push(loadImage(mouthsOpt[k]).catch(function () { return null; }));
      });
    }

    Promise.all(tasks).then(function (r) {
      imgs.base = r[0];
      imgs.eyes = r[1];
      imgs.mouth = r[2];
      if (mouthKeys) {
        imgs.mouthSet = {};
        mouthKeys.forEach(function (k, idx) { imgs.mouthSet[k] = r[3 + idx]; });
      }
      ready = true;
      emit('ready', api.size);

      if (opts.freeze) {
        // 冻结模式：只画一帧，用于截图 / 校验 / 静态展示
        var fz = opts.freeze;
        anim.eyeOpen = fz.eyeOpen != null ? fz.eyeOpen : 1;
        anim.mouth = fz.mouth != null ? fz.mouth : 0;
        anim.mouthW = fz.mouthW != null ? fz.mouthW : (1 - 0.28 * anim.mouth);
        anim.emotion = resolveEmotion(fz.emotion);
        anim.breath = fz.breath != null ? fz.breath : 0.5;
        anim.rot = fz.rot != null ? fz.rot : EMOTIONS[anim.emotion].rot;
        anim.lift = fz.lift != null ? fz.lift : 0;
        draw();
      } else {
        rafId = requestAnimationFrame(loop);
      }
    }).catch(function (e) {
      emit('error', e);
      console.error('[ClorindeCore]', e);
    });

    /* ---------- 鼠标跟随（可选） ---------- */
    if (opts.followPointer) {
      var onMove = function (e) {
        var x = e.touches ? e.touches[0].clientX : e.clientX;
        var y = e.touches ? e.touches[0].clientY : e.clientY;
        var r = canvas.getBoundingClientRect();
        var nx = ((x - r.left) / r.width - 0.5) * 2;
        var ny = ((y - r.top) / r.height - 0.5) * 2;
        api.look(Math.max(-1, Math.min(1, nx)), Math.max(-1, Math.min(1, ny)));
      };
      window.addEventListener('mousemove', onMove, { passive: true });
      window.addEventListener('touchmove', onMove, { passive: true });
      api._unbind = function () {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('touchmove', onMove);
      };
    }

    return api;
  }

  return {
    version: VERSION,
    mount: mount,
    EMOTIONS: EMOTIONS,
    DEFAULT_FACE: DEFAULT_FACE,
    resolveEmotion: resolveEmotion
  };
});
