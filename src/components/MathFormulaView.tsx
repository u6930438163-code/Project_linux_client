import React, { memo, useMemo } from 'react';
import {
  parseLatexTokens,
  renderLatexToPlainUnicode,
  type MathAstNode,
} from '../core/mathFormulaRenderer';

const ACCENT_GLYPH: Record<'hat' | 'tilde' | 'vec' | 'dot' | 'ddot', string> = {
  hat: '^',
  tilde: '˜',
  vec: '→',
  dot: '·',
  ddot: '··',
};

function renderMathNodes(nodes: MathAstNode[], keyPrefix: string): React.ReactNode[] {
  return nodes.map((node, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (node.type) {
      case 'text':
        return node.italic ? (
          <span key={key} className="math-var">
            {node.value}
          </span>
        ) : (
          <React.Fragment key={key}>{node.value}</React.Fragment>
        );
      case 'bold':
        return (
          <strong key={key} className="font-semibold text-white">
            {renderMathNodes(node.children, key)}
          </strong>
        );
      case 'frac':
        return (
          <span
            key={key}
            className="inline-flex flex-col items-center align-middle mx-1 leading-[1.1] text-[0.86em]"
          >
            <span className="border-b border-cyan-300/65 px-1.5 pb-[2px]">
              {renderMathNodes(node.num, `${key}-n`)}
            </span>
            <span className="px-1.5 pt-[2px]">{renderMathNodes(node.den, `${key}-d`)}</span>
          </span>
        );
      case 'sqrt':
        return (
          <span key={key} className="inline-flex items-baseline mx-0.5">
            <span className="text-cyan-300 select-none mr-[1px]">√</span>
            <span className="border-t border-cyan-300/65 px-1 leading-tight">
              {renderMathNodes(node.body, `${key}-s`)}
            </span>
          </span>
        );
      case 'overline':
        return (
          <span key={key} className="inline-block border-t border-cyan-200/75 leading-tight px-[1px]">
            {renderMathNodes(node.body, `${key}-ol`)}
          </span>
        );
      case 'underline':
        return (
          <span key={key} className="inline-block border-b border-cyan-200/75 leading-tight px-[1px]">
            {renderMathNodes(node.body, `${key}-ul`)}
          </span>
        );
      case 'boxed':
        return (
          <span
            key={key}
            className="inline-flex items-baseline rounded border border-cyan-400/45 bg-cyan-500/10 px-1.5 py-[1px] mx-0.5"
          >
            {renderMathNodes(node.body, `${key}-bx`)}
          </span>
        );
      case 'accent':
        return (
          <span key={key} className="relative inline-flex flex-col items-center leading-none mx-[1px]">
            <span
              aria-hidden="true"
              className="text-[0.62em] leading-none text-cyan-300/90 -mb-[0.15em] select-none"
            >
              {ACCENT_GLYPH[node.kind]}
            </span>
            <span>{renderMathNodes(node.body, `${key}-ac`)}</span>
          </span>
        );
      case 'matrix': {
        const leftFence =
          node.fence === 'paren'
            ? '('
            : node.fence === 'bracket'
              ? '['
              : node.fence === 'pipe'
                ? '|'
                : node.fence === 'brace' || node.fence === 'cases'
                  ? '{'
                  : '';
        const rightFence =
          node.fence === 'paren'
            ? ')'
            : node.fence === 'bracket'
              ? ']'
              : node.fence === 'pipe'
                ? '|'
                : node.fence === 'brace'
                  ? '}'
                  : '';
        return (
          <span key={key} className="inline-flex items-center align-middle mx-1">
            {leftFence && (
              <span className="text-cyan-300/80 text-[1.45em] font-light leading-none mr-1 select-none">
                {leftFence}
              </span>
            )}
            <span className="inline-flex flex-col gap-0.5">
              {node.rows.map((row, rIdx) => (
                <span key={`${key}-r${rIdx}`} className="inline-flex items-baseline gap-3">
                  {row.map((cell, cIdx) => (
                    <span key={`${key}-r${rIdx}-c${cIdx}`} className="text-left">
                      {renderMathNodes(cell, `${key}-r${rIdx}-c${cIdx}`)}
                    </span>
                  ))}
                </span>
              ))}
            </span>
            {rightFence && (
              <span className="text-cyan-300/80 text-[1.45em] font-light leading-none ml-1 select-none">
                {rightFence}
              </span>
            )}
          </span>
        );
      }
      case 'sub':
        return (
          <span key={key} className="inline-flex items-baseline">
            {renderMathNodes([node.base], `${key}-b`)}
            <sub className="ml-[0.5px]">{renderMathNodes(node.sub, `${key}-sub`)}</sub>
          </span>
        );
      case 'sup':
        return (
          <span key={key} className="inline-flex items-baseline">
            {renderMathNodes([node.base], `${key}-b`)}
            <sup className="ml-[0.5px]">{renderMathNodes(node.sup, `${key}-sup`)}</sup>
          </span>
        );
      case 'subsup':
        return (
          <span key={key} className="inline-flex items-baseline">
            {renderMathNodes([node.base], `${key}-b`)}
            <span className="inline-flex flex-col leading-none text-[0.68em] text-cyan-300/90 ml-[1px] align-middle">
              <span>{renderMathNodes(node.sup, `${key}-sup`)}</span>
              <span>{renderMathNodes(node.sub, `${key}-sub`)}</span>
            </span>
          </span>
        );
    }
  });
}

export const MathFormulaView: React.FC<{
  latex: string;
  display?: boolean;
  className?: string;
}> = memo(({ latex, display = false, className = '' }) => {
  const nodes = useMemo(() => parseLatexTokens(latex), [latex]);
  const plainLabel = useMemo(() => renderLatexToPlainUnicode(latex), [latex]);

  if (display) {
    return (
      <span
        role="math"
        aria-label={plainLabel}
        className={`math-display block my-2.5 rounded-xl px-4 py-3 text-cyan-50 text-[15px] leading-relaxed overflow-x-auto text-center ${className}`}
      >
        <span className="inline-flex flex-wrap items-center justify-center gap-x-0.5 gap-y-1">
          {renderMathNodes(nodes, 'mb')}
        </span>
      </span>
    );
  }

  const allowWrap = plainLabel.length > 26;
  return (
    <span
      role="math"
      aria-label={plainLabel}
      className={`math-inline align-baseline ${
        allowWrap ? 'inline break-words' : 'inline-flex items-baseline whitespace-nowrap'
      } ${className}`}
    >
      {renderMathNodes(nodes, 'mi')}
    </span>
  );
});
MathFormulaView.displayName = 'MathFormulaView';
