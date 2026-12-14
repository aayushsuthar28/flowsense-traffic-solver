import { BlockMath, InlineMath } from "react-katex";
import "katex/dist/katex.min.css";

/** KaTeX renderer that never crashes the app on a bad expression. */
export function Tex({ math, block = false, className }: { math: string; block?: boolean; className?: string }) {
  const renderError = () => <code className="text-xs text-red-600">{math}</code>;
  return <span className={className}>{block ? <BlockMath math={math} renderError={renderError} /> : <InlineMath math={math} renderError={renderError} />}</span>;
}
