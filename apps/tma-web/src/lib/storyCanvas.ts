import { TRANSLATIONS } from '../i18n/translations.ts';
import type { AccentAnalysisResult, PhoneticRule, UiLang } from '../types.ts';
import { ABR, drawAbr } from './abr.ts';

const W = 1080;
const H = 1920;
const UI = 'Onest, system-ui, sans-serif';
const READ = '"Gentium Book Plus", Georgia, serif';

function fillWrapped(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
): void {
  let line = '';
  let top = y;
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > maxWidth) {
      ctx.fillText(line, x, top);
      line = word;
      top += lineHeight;
    } else {
      line = next;
    }
  }
  ctx.fillText(line, x, top);
}

/** Draws a 1080x1920 share card: the learner's score under a bolt of their own voice cloth. */
export function renderStoryCard(
  canvas: HTMLCanvasElement,
  params: { result: AccentAnalysisResult; rules: PhoneticRule[]; uiLang: UiLang },
): void {
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const t = TRANSLATIONS[params.uiLang];
  const { result } = params;
  const pct = Math.round(result.intelligibility_pct);
  const left = 90;

  ctx.fillStyle = ABR.ground;
  ctx.fillRect(0, 0, W, H);

  // The cloth is woven from this test: every word opens the threads as far as it was clear
  const levels = result.words.length > 0 ? result.words.map((w) => w.score / 125) : [0.6];
  drawAbr(ctx, W, 760, { mode: 'live', timeMs: 0, levels, pitch: 14 });

  ctx.fillStyle = '#D5DBFF';
  ctx.font = `600 44px ${UI}`;
  ctx.fillText(t.storyHeadline, left, 900);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 260px ${UI}`;
  ctx.fillText(`${pct}%`, left - 10, 1130);
  ctx.fillStyle = '#FFB51F';
  ctx.font = `800 72px ${UI}`;
  ctx.fillText(result.estimated_cefr, W - left - ctx.measureText(result.estimated_cefr).width, 1130);

  const weakRules = [...new Set(result.words.filter((w) => w.color !== 'green').map((w) => w.uz_rule_id))]
    .map((id) => params.rules.find((rule) => rule.id === id))
    .filter((rule): rule is PhoneticRule => Boolean(rule))
    .slice(0, 3);
  if (weakRules.length > 0) {
    ctx.fillStyle = '#D5DBFF';
    ctx.font = `600 36px ${UI}`;
    ctx.fillText(t.storyFocus, left, 1260);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `400 92px ${READ}`;
    ctx.fillText(weakRules.map((rule) => rule.ipa).join('   '), left, 1375);
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `600 46px ${UI}`;
  fillWrapped(ctx, t.storySubline(pct), left, 1560, W - left * 2, 64);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 52px ${UI}`;
  ctx.fillText('Tilora', left, 1810);
}
