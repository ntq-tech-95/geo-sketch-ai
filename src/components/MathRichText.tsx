import React from 'react';
import katex from 'katex';
import 'katex/dist/katex.min.css';

interface MathRichTextProps {
  text: string;
  className?: string;
}

/**
 * Render mixed Vietnamese prose and LaTeX math ($...$, $$...$$, \(...\), \[...\]) using KaTeX.
 */
export const MathRichText: React.FC<MathRichTextProps> = ({ text, className = '' }) => {
  const tokenRegex = /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$[^$\n]+\$)/g;
  const parts = text.split(tokenRegex);

  return (
    <span className={className}>
      {parts.map((part, idx) => {
        if (!part) return null;
        let tex: string | null = null;
        let displayMode = false;

        if (part.startsWith('$$') && part.endsWith('$$')) {
          tex = part.slice(2, -2);
          displayMode = true;
        } else if (part.startsWith('\\[') && part.endsWith('\\]')) {
          tex = part.slice(2, -2);
          displayMode = true;
        } else if (part.startsWith('\\(') && part.endsWith('\\)')) {
          tex = part.slice(2, -2);
        } else if (part.startsWith('$') && part.endsWith('$') && part.length > 2) {
          tex = part.slice(1, -1);
        }

        if (tex !== null) {
          try {
            const html = katex.renderToString(tex.trim(), {
              displayMode,
              throwOnError: false,
              strict: false,
            });
            return (
              <span
                key={idx}
                className={displayMode ? 'my-1 block overflow-x-auto text-center' : 'inline-block align-middle'}
                dangerouslySetInnerHTML={{ __html: html }}
              />
            );
          } catch {
            return <span key={idx}>{part}</span>;
          }
        }
        return <span key={idx}>{part}</span>;
      })}
    </span>
  );
};
