import { createServer } from 'node:http';
import { env } from '../config/env.js';
import {
  POC_DIAGNOSTIC_SENTENCES,
  UZBEK_L1_RULES,
  type AccentTarget,
  type UiLang,
} from '../domain/phonetics.js';
import { analyzeAccent } from '../integrations/accentAnalyzer.js';
import { synthesizeWithFallback } from '../integrations/ttsRouter.js';

const PORT = 4321;

const RECORDER_HTML = `<!doctype html>
<html lang="uz">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Tilora AI — 0-Bosqich Aksent PoC Recorder</title>
  <style>
    :root {
      --indigo: #1B365D;
      --teal: #0D7377;
      --bg: #F4F7FA;
      --white: #FFFFFF;
    }
    body { font-family: system-ui, -apple-system, sans-serif; background: var(--bg); color: #162235; margin: 0; padding: 24px; }
    .wrap { max-width: 760px; margin: 0 auto; background: var(--white); border-radius: 16px; padding: 24px; box-shadow: 0 10px 30px rgba(27,54,93,0.08); }
    .hdr { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #E8EEF5; padding-bottom: 14px; margin-bottom: 18px; }
    .brand { font-weight: 800; font-size: 20px; color: var(--indigo); }
    .badge { background: var(--teal); color: #fff; font-size: 12px; padding: 4px 10px; border-radius: 99px; font-weight: 600; }
    label { font-size: 13px; font-weight: 600; color: #4A5B73; display: block; margin-bottom: 6px; }
    select, button { font-size: 15px; border-radius: 10px; padding: 10px 14px; border: 1px solid #CFD8E3; }
    .row { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 14px; }
    .sentence-box { background: #F0F5FA; border-left: 4px solid var(--indigo); padding: 16px; border-radius: 8px; font-size: 18px; font-weight: 600; margin: 14px 0; }
    .controls { display: flex; gap: 10px; flex-wrap: wrap; margin: 14px 0; }
    button.primary { background: var(--indigo); color: #fff; border: none; cursor: pointer; font-weight: 600; }
    button.teal { background: var(--teal); color: #fff; border: none; cursor: pointer; font-weight: 600; }
    button.danger { background: #C62828; color: #fff; border: none; cursor: pointer; font-weight: 600; }
    button:disabled { opacity: 0.5; cursor: not-allowed; }
    .result { margin-top: 20px; padding: 16px; border-radius: 12px; background: #F9FBFD; border: 1px solid #DCE5F0; }
    .word-chip { display: inline-block; padding: 4px 10px; border-radius: 8px; margin: 4px; font-weight: 600; font-size: 14px; }
    .green { background: #E6F6EC; color: #137333; border: 1px solid #A8DAB5; }
    .yellow { background: #FEF7E0; color: #B06000; border: 1px solid #FDD663; }
    .red { background: #FCE8E6; color: #C5221F; border: 1px solid #F6AEA9; }
    .tip-item { margin-top: 8px; font-size: 14px; padding: 8px 10px; background: #fff; border-radius: 8px; border: 1px solid #E8EEF5; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="hdr">
      <div class="brand">Tilora AI — 0-Bosqich PoC</div>
      <span class="badge">$0 RAM-Only Audio X-Ray</span>
    </div>
    <div class="row">
      <div>
        <label for="sentence">15 ta O'zbek L1 Diagnostik Gaplar</label>
        <select id="sentence" style="width:100%"></select>
      </div>
      <div class="row" style="margin-bottom:0">
        <div>
          <label for="accent">Aksent</label>
          <select id="accent" style="width:100%">
            <option value="US">US (General American)</option>
            <option value="UK">UK (RP)</option>
          </select>
        </div>
        <div>
          <label for="lang">Til / Alifbo</label>
          <select id="lang" style="width:100%">
            <option value="uz_latn">O'zbek (Lotin)</option>
            <option value="uz_cyrl">Ўзбек (Кирилл)</option>
            <option value="ru">Русский</option>
            <option value="en">English</option>
          </select>
        </div>
      </div>
    </div>

    <div class="sentence-box" id="sentenceText"></div>

    <div class="controls">
      <button class="teal" id="listenBtn">Native Ovozni Eshitish</button>
      <button class="primary" id="recordBtn">Mikrofon Bilan Yozish</button>
      <button class="danger" id="stopBtn" disabled>To'xtatish va Tahlil Qilish</button>
    </div>
    <div id="status" style="font-size:13px;color:#4A5B73;">Tayyor.</div>
    <div id="result" class="result" style="display:none"></div>
  </div>

  <script>
    const SENTENCES = __SENTENCES__;
    const sel = document.getElementById('sentence');
    const txt = document.getElementById('sentenceText');
    const statusEl = document.getElementById('status');
    const resultEl = document.getElementById('result');
    const recordBtn = document.getElementById('recordBtn');
    const stopBtn = document.getElementById('stopBtn');
    const listenBtn = document.getElementById('listenBtn');

    SENTENCES.forEach((s) => {
      const opt = document.createElement('option');
      opt.value = s.id;
      opt.textContent = '#' + s.id + ' [' + s.domain + '] ' + s.text.slice(0, 48) + '...';
      sel.appendChild(opt);
    });
    const currentSentence = () => SENTENCES.find((s) => s.id === Number(sel.value)) || SENTENCES[0];
    const renderSentence = () => { txt.textContent = currentSentence().text; };
    sel.addEventListener('change', renderSentence);
    renderSentence();

    listenBtn.onclick = async () => {
      statusEl.textContent = 'Native TTS yaratilmoqda...';
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: currentSentence().text, targetAccent: document.getElementById('accent').value })
      });
      if (!res.ok) { statusEl.textContent = 'TTS xatosi'; return; }
      const blob = await res.blob();
      const audio = new Audio(URL.createObjectURL(blob));
      audio.play();
      statusEl.textContent = 'Native audio ijro etilmoqda.';
    };

    let audioCtx, processor, stream, chunks = [];
    recordBtn.onclick = async () => {
      chunks = [];
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioCtx = new AudioContext({ sampleRate: 16000 });
      const src = audioCtx.createMediaStreamSource(stream);
      processor = audioCtx.createScriptProcessor(4096, 1, 1);
      processor.onaudioprocess = (e) => {
        chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
      };
      src.connect(processor);
      processor.connect(audioCtx.destination);
      recordBtn.disabled = true;
      stopBtn.disabled = false;
      statusEl.textContent = 'Gapiring... Yozilmoqda (16kHz PCM WAV)';
    };

    function encodeWav(floatChunks, sampleRate) {
      const len = floatChunks.reduce((a, b) => a + b.length, 0);
      const buf = new ArrayBuffer(44 + len * 2);
      const view = new DataView(buf);
      const writeStr = (o, s) => { for (let i=0;i<s.length;i++) view.setUint8(o+i, s.charCodeAt(i)); };
      writeStr(0, 'RIFF'); view.setUint32(4, 36 + len * 2, true); writeStr(8, 'WAVE');
      writeStr(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
      view.setUint16(22, 1, true); view.setUint32(24, sampleRate, true);
      view.setUint32(28, sampleRate * 2, true); view.setUint16(32, 2, true);
      view.setUint16(34, 16, true); writeStr(36, 'data'); view.setUint32(40, len * 2, true);
      let offset = 44;
      for (const chunk of floatChunks) {
        for (let i = 0; i < chunk.length; i++) {
          const s = Math.max(-1, Math.min(1, chunk[i]));
          view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
          offset += 2;
        }
      }
      return new Blob([buf], { type: 'audio/wav' });
    }

    stopBtn.onclick = async () => {
      processor.disconnect();
      stream.getTracks().forEach((t) => t.stop());
      const wavBlob = encodeWav(chunks, audioCtx.sampleRate);
      await audioCtx.close();
      recordBtn.disabled = false;
      stopBtn.disabled = true;
      statusEl.textContent = 'AI aksent tahlili bajarilmoqda (RAM-only)...';

      const form = new FormData();
      form.append('audio', wavBlob, 'clip.wav');
      form.append('expectedText', currentSentence().text);
      form.append('targetAccent', document.getElementById('accent').value);
      form.append('uiLang', document.getElementById('lang').value);

      const res = await fetch('/api/analyze', { method: 'POST', body: form });
      const data = await res.json();
      if (!res.ok) {
        statusEl.textContent = 'Xato: ' + (data.error || 'Tahlil bajarilmadi');
        return;
      }
      statusEl.textContent = 'Tayyor (' + data.latencyMs + 'ms | ' + data.accentProvider + ')';
      resultEl.style.display = 'block';
      resultEl.innerHTML =
        '<h3>Natija: ' + data.intelligibility_pct + '% | Daraja: ' + data.estimated_cefr + ' | Aksent ta\\'siri: ' + data.accent_influence + '</h3>' +
        '<p>' + data.summary_localized + '</p>' +
        '<div>' + data.words.map((w) => '<span class="word-chip ' + w.color + '">' + w.word + ' (' + w.score + ')</span>').join('') + '</div>' +
        '<div>' + data.words.filter((w) => w.color !== 'green').map((w) => '<div class="tip-item"><strong>' + w.word + '</strong> (Rule #' + (w.uz_rule_id || '-') + '): ' + w.tip_localized + '</div>').join('') + '</div>';
    };
  </script>
</body>
</html>`;

const server = createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(RECORDER_HTML.replace('__SENTENCES__', JSON.stringify(POC_DIAGNOSTIC_SENTENCES)));
    return;
  }

  if (req.method === 'GET' && req.url === '/api/rules') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ rules: UZBEK_L1_RULES, bot: env.TELEGRAM_BOT_USERNAME }));
    return;
  }

  if (req.method === 'POST' && req.url === '/api/tts') {
    const bodyChunks: Buffer[] = [];
    for await (const chunk of req) bodyChunks.push(Buffer.from(chunk));
    const body = JSON.parse(Buffer.concat(bodyChunks).toString('utf8')) as {
      text: string;
      targetAccent?: AccentTarget;
    };
    const tts = await synthesizeWithFallback({
      text: body.text,
      targetAccent: body.targetAccent ?? 'US',
    });
    res.writeHead(200, { 'Content-Type': tts.mimeType });
    res.end(tts.audioBuffer);
    return;
  }

  if (req.method === 'POST' && req.url === '/api/analyze') {
    try {
      const contentType = req.headers['content-type'] ?? '';
      const rawChunks: Buffer[] = [];
      for await (const chunk of req) rawChunks.push(Buffer.from(chunk));
      const rawBody = Buffer.concat(rawChunks);

      const webReq = new Request('http://localhost/api/analyze', {
        method: 'POST',
        headers: { 'content-type': contentType },
        body: rawBody,
      });
      const form = await webReq.formData();
      const audioFile = form.get('audio') as File | null;
      if (!audioFile) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Audio topilmadi' }));
        return;
      }
      const audioBuffer = Buffer.from(await audioFile.arrayBuffer());
      const analysis = await analyzeAccent({
        audioBuffer,
        mimeType: audioFile.type || 'audio/wav',
        expectedTextOrPrompt: String(form.get('expectedText') ?? ''),
        targetAccent: (String(form.get('targetAccent') ?? 'US') as AccentTarget) || 'US',
        uiLang: (String(form.get('uiLang') ?? 'uz_latn') as UiLang) || 'uz_latn',
      });

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(analysis));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'Server error' }));
    }
    return;
  }

  res.writeHead(404);
  res.end('Not found');
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Tilora 0-Bosqich PoC Recorder ishga tushdi: http://127.0.0.1:${PORT}`);
});
