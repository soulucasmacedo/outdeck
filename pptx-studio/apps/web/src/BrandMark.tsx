export default function BrandMark({ className = '' }: { className?: string }) {
  return <svg className={`brand-symbol ${className}`} width="36" height="36" viewBox="0 0 36 36" fill="none" aria-hidden="true">
    <path d="M6 24.5 19.5 29 30 16.5" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" opacity=".4"/>
    <path d="M6 18.5 19.5 23 30 10.5" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" opacity=".7"/>
    <path d="m6 12.5 13.5 4.5L30 4.5M22.5 4.5H30V12" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>;
}
