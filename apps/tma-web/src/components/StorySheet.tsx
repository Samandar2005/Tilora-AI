import { useEffect, useRef, useState } from 'react';
import { TRANSLATIONS } from '../i18n/translations.ts';
import { renderStoryCard } from '../lib/storyCanvas.ts';
import type { AccentAnalysisResult, PhoneticRule, UiLang } from '../types.ts';
import { Icon } from './Icon.tsx';
import { Sheet } from './ui.tsx';

export function StorySheet({
  result,
  rules,
  uiLang,
  onClose,
}: {
  result: AccentAnalysisResult;
  rules: PhoneticRule[];
  uiLang: UiLang;
  onClose: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [copied, setCopied] = useState(false);
  const t = TRANSLATIONS[uiLang];
  const pct = Math.round(result.intelligibility_pct);
  const caption = t.storySubline(pct);
  const fileName = `tilora-${pct}.png`;

  useEffect(() => {
    let mounted = true;
    const draw = () => {
      if (mounted && canvasRef.current) {
        renderStoryCard(canvasRef.current, { result, rules, uiLang });
      }
    };
    draw();
    void document.fonts?.ready.then(draw); // canvas text does not repaint itself when fonts arrive
    return () => {
      mounted = false;
    };
  }, [result, rules, uiLang]);

  const download = () => {
    if (!canvasRef.current) return;
    const link = document.createElement('a');
    link.download = fileName;
    link.href = canvasRef.current.toDataURL('image/png');
    link.click();
  };

  const share = async () => {
    const canvas = canvasRef.current;
    if (canvas && navigator.canShare) {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      const file = blob && new File([blob], fileName, { type: 'image/png' });
      if (file && navigator.canShare({ files: [file] })) {
        // Rejects when the learner closes the system dialog, which is not an error
        await navigator.share({ files: [file], text: caption }).catch(() => undefined);
        return;
      }
    }
    const url = `https://t.me/share/url?url=${encodeURIComponent('https://t.me/tiloraAi_bot')}&text=${encodeURIComponent(caption)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const copy = async () => {
    await navigator.clipboard.writeText(caption);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <Sheet title={t.storyTitle} closeLabel={t.close} onClose={onClose}>
      <canvas ref={canvasRef} className="story-canvas" role="img" aria-label={caption} />
      <div className="stack" style={{ gap: 8 }}>
        <button type="button" className="btn primary" onClick={() => void share()}>
          <Icon name="share" />
          {t.storyShare}
        </button>
        <div className="pair">
          <button type="button" className="btn" onClick={download}>
            {t.storyDownload}
          </button>
          <button type="button" className="btn" onClick={() => void copy()}>
            {copied ? t.copied : t.storyCopy}
          </button>
        </div>
      </div>
    </Sheet>
  );
}
