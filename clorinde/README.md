# 克洛琳德 · 可驱动的 2D 角色形象

把一个立绘变成**能被任意程序驱动**的角色：会呼吸、会眨眼、会转头、说话带口型、有六种表情。

不依赖任何框架，不需要 GPU，不需要联网。Python 起个服务，或者两行 `script` 就能用。

```
别人的 character 模型 / 任何程序
        ↓  一句话 + 情绪
   avatar.say(text, {emotion})      ← JS
   POST /api/say                    ← HTTP
        ↓
   形象层（本项目）
```

**它不做什么**：不含对话逻辑、不接大模型、不管业务。你把文本喂进来，它负责演。

---

## 快速开始

### 方式 A：双击启动（带 HTTP 接口）

```
双击 启动.bat  →  浏览器自动打开 http://127.0.0.1:8770/
```

然后任何程序都能调：

```bash
curl -X POST http://127.0.0.1:8770/api/say \
  -H "Content-Type: application/json" \
  -d '{"text":"决斗，开始。","emotion":"cold"}'
```

页面上的角色会立刻张嘴说话、表情变冷。

### 方式 B：只嵌形象（不要服务）

```html
<script src="clorinde.core.js"></script>
<script src="clorinde-avatar.js"></script>

<clorinde-avatar src="assets/char_bust.png" mode="chat"></clorinde-avatar>
```

双击 HTML 就能看，`file://` 下正常工作。

---

## 三种接入方式

| | 适用场景 | 入口 |
|---|---|---|
| **Web Component** | 塞进任意网页，最省事 | `<clorinde-avatar>` |
| **引擎 API** | 已有自己的界面，只要形象 | `ClorindeCore.mount()` |
| **HTTP 接口** | 后端程序、别的语言、机器人 | `POST /api/say` |

打开 `demo.html` 是这三种方式的活示例。

---

## 一、Web Component

### 属性

| 属性 | 默认 | 说明 |
|---|---|---|
| `src` | `assets/char_bust.png` | 半身立绘 |
| `mode` | `chat` | `chat` 带对话界面 / `bare` 只有角色 |
| `height` | `min(62vh,520px)` | 画布高度 |
| `name` | 克洛琳德 | 铭牌主标题 |
| `subtitle` | Clorinde · Champion Duelist | 铭牌副标题 |
| `greeting` | 默认台词 | 开场白 |
| `placeholder` | — | 输入框占位文字 |
| `follow-pointer` | `true` | 头部是否跟随鼠标 |
| `api-key` | — | DeepSeek key（只在 chat 模式自己对话时用） |
| `persona` | 内置人设 | 覆盖 system prompt |

### 方法

| 方法 | 说明 |
|---|---|
| `say(text, {emotion, duration})` | 说话（只驱动口型，不发请求）|
| `setEmotion(name)` | 换表情 |
| `blink()` | 主动眨一次眼 |
| `look(nx, ny)` | 头部朝向，`-1` ~ `1` |
| `getState()` | 读当前状态 |
| `setResponder(fn)` | **接你自己的模型**（替代内置 DeepSeek） |
| `ask(text)` | 发一句并等回复（用内置或 responder） |
| `clearHistory()` | 清空对话 |

### 接自己的模型（重点）

```js
const av = document.querySelector('clorinde-avatar');

// 你只需要返回 { text, emotion }
av.setResponder(async (userText, history) => {
  const r = await fetch('https://你的后端/chat', {
    method: 'POST',
    body: JSON.stringify({ msg: userText, history })
  });
  const data = await r.json();
  return { text: data.reply, emotion: data.mood };
});
```

`emotion` 返回什么都不怕：认不出来的一律当 `neutral`，也支持 `happy`/`serious`/`angry` 这类别名自动映射。

### 事件

```js
av.addEventListener('clorinde:ready',   e => console.log('就绪', e.detail));
av.addEventListener('clorinde:reply',   e => console.log('回复', e.detail));
av.addEventListener('clorinde:emotion', e => console.log('表情', e.detail));
av.addEventListener('clorinde:error',   e => console.log('出错', e.detail));
```

---

## 二、引擎 API

```js
const stage = ClorindeCore.mount(canvasElement, {
  src: 'assets/char_bust.png',
  followPointer: true
});

stage.say('这句话会自动对口型。', { emotion: 'smile' });
```

### 方法全表

| 方法 | 参数 | 说明 |
|---|---|---|
| `say(text, opts)` | `opts.emotion` / `opts.duration` / `opts.msPerChar` | 按字符推进口型，遇标点闭嘴停顿 |
| `setEmotion(name)` | 见下表 | 换表情 |
| `setSpeaking(bool)` | — | 外部 TTS 用，手动开关说话态 |
| `setMouth(0~1)` | — | 直接设定张口程度 |
| `blink()` | — | 主动眨眼 |
| `look(nx, ny)` | `-1` ~ `1` | 头部朝向 |
| `getState()` | — | `{emotion, speaking, eyeOpen, mouth, headRot}` |
| `on(event, fn)` | `ready`/`say`/`speakend`/`blink`/`emotion`/`error` | 订阅事件 |
| `destroy()` | — | 卸载，停 RAF、解绑监听 |

### 情绪表

| 值 | 效果 |
|---|---|
| `neutral` | 平静 |
| `smile` | 浅笑（眼微眯、头微倾） |
| `soft` | 柔和（眼半眯） |
| `cold` | 冷淡（眼眯、头略侧） |
| `surprised` | 意外（头后仰、眨眼变快） |
| `sad` | 低落（眼垂、头低） |

别名：`happy`/`joy`→`smile`，`gentle`/`tender`→`soft`，`serious`/`angry`→`cold`，`shock`/`surprise`→`surprised`，`upset`/`down`→`sad`。

---

## 三、HTTP 接口

启动：`python server.py`（默认 `127.0.0.1:8770`）

| 方法 | 路径 | Body | 说明 |
|---|---|---|---|
| GET | `/api/state` | — | 当前状态 |
| GET | `/api/events` | — | SSE 事件流（页面订阅用） |
| POST | `/api/say` | `{text, emotion, duration?}` | 让她说话 |
| POST | `/api/emotion` | `{emotion}` | 只换表情 |
| POST | `/api/act` | `{action:"blink"}` 或 `{action:"look", nx, ny}` | 眨眼 / 转头 |
| POST | `/api/ask` | `{text, history?}` | 服务端调大模型并演出来 |

返回统一是 JSON，`sent_to` 表示推送给了几个已连页面。

`/api/ask` 需要环境变量 `DEEPSEEK_API_KEY`，没配会返回占位文本。

```bash
# Windows PowerShell / cmd
set DEEPSEEK_API_KEY=sk-xxx
python server.py
```

---

## 接对话模型

`connect.html` 是给这件事准备的：**选类型 → 填地址 → 保存 → 直接对话**，不用改代码。

### 常见的开源项目对应哪一档

| 你用的项目 | 选哪个适配器 | 地址怎么填 |
|---|---|---|
| vLLM / SGLang | `openai` | `http://127.0.0.1:8000/v1` |
| Ollama | `ollama` 或 `openai` | `http://127.0.0.1:11434` |
| LM Studio | `openai` | `http://127.0.0.1:1234/v1` |
| one-api / new-api | `openai` | 你的网关地址 + `/v1` |
| Dify | `openai` | `https://api.dify.ai/v1`（要填 Key） |
| FastGPT / RAGFlow | `openai` | 各自服务地址 + `/v1` |
| Text Generation WebUI | `openai` | 开启 API 后 `http://127.0.0.1:5000/v1` |
| 自己写的后端 | `custom` | 传一个 `fn(userText, history)` 进去 |

**判断方法**：如果它能响应 `POST /v1/chat/completions`，就选 `openai`。现在绝大多数项目都做了这一层兼容。

### 代码里怎么接

```html
<script src="clorinde.core.js"></script>
<script src="clorinde-adapters.js"></script>
<script src="clorinde-avatar.js"></script>

<clorinde-avatar id="av" src="assets/char_bust_2x.png" mode="chat"></clorinde-avatar>

<script>
av.setResponder(ClorindeAdapters.openai({
  baseURL: 'http://127.0.0.1:8000/v1',
  model: 'qwen2.5-7b',
  apiKey: ''          // 本地模型留空
}));
</script>
```

Ollama 换成 `ClorindeAdapters.ollama({ model: 'qwen2.5' })`。

自己的后端：

```js
av.setResponder(ClorindeAdapters.custom(async (userText, history) => {
  const r = await fetch('/你的接口', { method: 'POST', body: JSON.stringify({ q: userText, history }) });
  const j = await r.json();
  return { text: j.reply, emotion: 'smile' };   // emotion 可以不给，会自动推断
}));
```

### 流式是自动的

适配器内部按 SSE 解析，每收到一段就调 `onDelta`，形象边收字边动嘴——不用你额外处理。

如果模型不支持流式，配 `stream: false`，会等全文再一次性演。

### 情绪从哪来

三层兜底，依次尝试：

1. **模型自己标**：`SYSTEM_PROMPT` 里要求回复以 `<<emo:smile>>` 开头，解析后剥掉标记
2. **关键词推断**：模型没标时，本地扫一遍文本猜（`inferEmotion`）
3. **固定值**：都不想用就写死 `emotion: 'neutral'`

想换人设，改 `SYSTEM_PROMPT` 那个字符串就行，但**别删掉情绪标记那一段**，否则表情就只剩关键词猜的。

### 跨域（大概率会遇到）

浏览器直连本地服务会被 CORS 拦。三个解法：

| 服务 | 解法 |
|---|---|
| Ollama | 设环境变量 `OLLAMA_ORIGINS=*` 后重启 |
| vLLM | 启动加 `--allowed-origins "*"` |
| 其他 | 走 `server.py` 代理：改它的 `call_llm()`，前端用 `POST /api/ask` |

---

## 换成你自己的角色

现在的素材是克洛琳德。换人只需要 **3 张图 + 6 个参数**。

### 需要准备的图

| 文件 | 内容 | 要求 |
|---|---|---|
| `char_bust.png` | 半身立绘，头到胸 | 透明底，约 500×680 |
| `char_eyes_closed.png` | 闭眼图层 | **同尺寸**，只有眼周有内容 |
| `char_mouth_open.png` | 张嘴图层 | **同尺寸**，只有嘴部有内容 |

后两张是透明叠加层，可以直接用 AI 图生图做（提示词：只把眼睛闭上/只把嘴张开，其余完全不变），再抠出局部。

### 需要标定的参数

在 `mount()` 或组件的 `face` 选项里覆盖：

| 参数 | 含义 | 怎么量 |
|---|---|---|
| `cutY` / `pivotX` | 头部旋转圆心（脖子） | 找脖子最窄处的中点 |
| `eyeLayerTop` / `eyeLayerBottom` | 闭眼图层的上下边界 | 闭眼层不透明像素的包围盒 |
| `mouthBox` | 嘴部包围盒 `{x,y,w,h}` | 同上，量嘴部图层 |
| `headX0` / `headX1` / `headY1` | 头部活动区域 | **边界必须落在发丝内部**，否则会露出接缝 |
| `headFeather` | 边缘羽化像素 | 9–12 |

```js
ClorindeCore.mount(canvas, {
  src: 'assets/char_bust.png',
  face: {
    cutY: 288, pivotX: 240,
    eyeLayerTop: 192, eyeLayerBottom: 229,
    mouthBox: { x: 217, y: 247, w: 31, h: 10 },
    headX0: 189, headX1: 299, headY1: 302, headFeather: 9
  }
});
```

调参用 `_states.html` / `_motion.html` / `_mouth.html` 这三个校验页，改参数后截图对比最快。

---

## 踩过的坑（换角色会再遇到）

1. **抠图白边** — 从纯色背景抠图时，紧贴轮廓的浅灰抗锯齿会被当成实体，边缘留一圈白。要做形态学腐蚀 + 向内取实色，见 `clean_edges.py`。
2. **闭眼不能程序画** — 色块填充、拉伸皮肤、加阴影三种做法都试过，全部假。只能用 AI 生成真实闭眼图再对位贴回。
3. **头部旋转别横切** — 整条水平线切分会把垂发切断。要限定在头部区域内旋转 + 羽化混合，边界藏在发丝里。
4. **口型别压太扁** — 图层压缩到很扁时盖不住原唇线，会露出"双层嘴唇"。说话时张口下限设 0.42。

---

## 文件说明

```
clorinde/
├─ 启动.bat                  双击启动服务
├─ server.py                 HTTP 接口 + 静态服务
├─ demo.html                 三种接入方式的活示例
├─ index.html                独立对话页（演示用）
├─ clorinde.core.js          渲染引擎（UMD）
├─ clorinde-avatar.js        Web Component
├─ assets/
│   ├─ char_bust.png         半身立绘
│   ├─ char_eyes_closed.png  闭眼图层
│   └─ char_mouth_open.png   张嘴图层
└─ 工具脚本（换角色时用）
    ├─ cutout.py             抠图
    ├─ clean_edges.py        修边缘白边
    ├─ bake_closed_eyes.py   烘焙闭眼图层
    └─ _states/_motion/_mouth.html   参数校验页
```

---

## 常见问题

**Q：双击 HTML 打开，HTTP 那几个按钮报错？**
A：`file://` 下没有服务，正常。先跑 `启动.bat`，再从 `http://127.0.0.1:8770/demo.html` 打开。

**Q：角色边缘一圈亮边？**
A：素材抠图没处理干净，跑一次 `clean_edges.py`。

**Q：转头时脸颊有接缝？**
A：`headX0` / `headX1` 的范围太宽，超出了发丝轮廓。收窄到发丝内部。

**Q：她不说话，只张嘴？**
A：本来就不出声。要声音得自己接 TTS（`setSpeaking(true)` + `setMouth()` 手动驱动）。

**Q：能换成立绘以外的图吗？**
A：可以，但必须是「半身 + 正面 + 透明底」。侧身、全身、带复杂背景的都标不准参数。
