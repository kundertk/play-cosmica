import { Link } from 'react-router-dom';

/** Unallocated points belong to the current empire; zero means no attention is needed. */
export function ResearchAttentionLink({ to, points, label = 'Research' }: { to: string; points?: number | null; label?: string }) {
  const available = points != null && points > 0 ? points : 0;
  return <Link className="game-attention-link self-center text-sm underline" data-attention={available > 0 || undefined}
    aria-label={available ? `${label}: ${available} research ${available === 1 ? 'point' : 'points'} to allocate` : undefined} to={to}>
    {label}{available > 0 && <span aria-hidden="true" className="game-attention-badge">{available} to allocate</span>}
  </Link>;
}
